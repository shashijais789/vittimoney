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

  const M = window.VMOverviewNext;
  const opts = { today: '2026-11-15' };
  const valid = { type: 'income', amount: 100, date: '2026-10-01' };
  const account = { id: 'secret-account-id', name: 'Secret Account XYZ' };
  const scenarios = {
    fresh: M && M.select({ accounts: [], transactions: [] }, opts),
    accounts: M && M.select({ accounts: [account], transactions: [] }, opts),
    partial: M && M.select({ accounts: [account], transactions: [valid],
      cashflow: { coverage: 1, complete: false } }, opts),
    complete: M && M.select({ accounts: [account], transactions: [valid],
      cashflow: { coverage: 3, complete: true } }, opts)
  };

  check('module is exposed', function () {
    if (!M || typeof M.select !== 'function' || typeof M.cashflowCoverage !== 'function') {
      throw new Error('VMOverviewNext missing');
    }
    return 'loaded';
  });

  check('safe hrefs are frozen and limited to four local anchors', function () {
    if (!Object.isFrozen(M.SAFE_HREFS)) throw new Error('SAFE_HREFS not frozen');
    const hrefs = Array.from(M.SAFE_HREFS).sort();
    return eq(hrefs.join(','), '#accountsSection,#backupCheckSection,#cashflowHealthSection,#transactionsSection');
  });

  check('a fresh profile selects the account card then backup', function () {
    eq(scenarios.fresh.length, 2);
    eq(scenarios.fresh[0].id, 'firstAccount');
    eq(scenarios.fresh[0].title, 'Add your first account');
    eq(scenarios.fresh[0].detail, 'Add accounts on this device to see your net worth here.');
    eq(scenarios.fresh[0].href, '#accountsSection');
    eq(scenarios.fresh[0].cta, 'Add account');
    eq(scenarios.fresh[1].id, 'verifyBackup');
    return eq(scenarios.fresh[1].href, '#backupCheckSection');
  });

  check('accounts without transactions select the transaction card then backup', function () {
    eq(scenarios.accounts.length, 2);
    eq(scenarios.accounts[0].id, 'firstTransaction');
    eq(scenarios.accounts[0].title, 'Record a transaction');
    eq(scenarios.accounts[0].detail,
      'Record income or expenses on this device so local cash-flow views can build.');
    eq(scenarios.accounts[0].href, '#transactionsSection');
    eq(scenarios.accounts[0].cta, 'Record transaction');
    return eq(scenarios.accounts[1].id, 'verifyBackup');
  });

  check('partial history shows the exact count and never says healthy', function () {
    eq(scenarios.partial[0].title, 'Keep recording cash-flow history');
    eq(scenarios.partial[0].detail, 'Building history — 1 of 3 complete months.');
    eq(scenarios.partial[0].href, '#cashflowHealthSection');
    if (/healthy/i.test(JSON.stringify(scenarios.partial))) throw new Error('healthy leaked');
    return 'exact partial copy';
  });

  check('complete history shows the review card', function () {
    eq(scenarios.complete[0].title, 'Review cash-flow health');
    eq(scenarios.complete[0].detail, 'Three complete months of recorded data are available locally.');
    eq(scenarios.complete[0].cta, 'Review locally');
    return eq(scenarios.complete[1].id, 'verifyBackup');
  });

  check('coverage is clamped to an integer from 0 to 3', function () {
    const cards = M.select({ accounts: [account], transactions: [valid],
      cashflow: { coverage: 99, complete: false } }, opts);
    eq(cards[0].detail, 'Building history — 3 of 3 complete months.');
    const low = M.select({ accounts: [account], transactions: [valid],
      cashflow: { coverage: 'nonsense', complete: false } }, opts);
    return eq(low[0].detail, 'Building history — 0 of 3 complete months.');
  });

  check('cashflowCoverage counts only the three previous complete months', function () {
    const rows = [
      { type: 'income', amount: 100, date: '2026-08-01' },
      { type: 'expense', amount: '25', date: '2026-09-30' },
      { type: ' INCOME ', amount: 1, date: '2026-10-15' }
    ];
    const summary = M.cashflowCoverage(rows, opts);
    eq(summary.coverage, 3);
    eq(summary.complete, true);
    if (!Object.isFrozen(summary)) throw new Error('summary not frozen');
    return eq(Object.keys(summary).sort().join(','), 'complete,coverage');
  });

  check('cashflowCoverage ignores the current month', function () {
    const rows = [
      { type: 'income', amount: 100, date: '2026-11-01' },
      { type: 'expense', amount: 10, date: '2026-11-30' }
    ];
    const summary = M.cashflowCoverage(rows, opts);
    eq(summary.coverage, 0);
    return eq(summary.complete, false);
  });

  check('cashflowCoverage rejects invalid, non-positive and future rows', function () {
    const rows = [
      { type: 'income', amount: 100, date: '2026-09-01' },
      { type: 'expense', amount: '50', date: '2026-10-02' },
      { type: 'income', amount: 1, date: '2026-11-01' },
      { type: 'income', amount: 1, date: '2026-12-01' },
      { type: 'income', amount: 1, date: '2026-02-30' },
      { type: 'income', amount: 1, date: '2025-02-29' },
      { type: 'income', amount: 1, date: '2026-13-01' },
      { type: 'other', amount: 1, date: '2026-08-01' },
      { type: 'income', amount: 0, date: '2026-08-02' },
      { type: 'income', amount: '', date: '2026-08-03' },
      { type: 'income', amount: 1, date: 'not-a-date' }
    ];
    const summary = M.cashflowCoverage(rows, opts);
    eq(summary.coverage, 2);
    return eq(summary.complete, false);
  });

  check('cashflowCoverage accepts optional ISO stamps on row dates', function () {
    const rows = [
      { type: 'income', amount: 100, date: '2026-08-01T00:00:00.000Z' },
      { type: 'expense', amount: 25, date: '2026-09-30 18:45' },
      { type: 'income', amount: 1, date: '2026-10-15T' }
    ];
    const summary = M.cashflowCoverage(rows, opts);
    eq(summary.coverage, 3);
    return eq(summary.complete, true);
  });

  check('stamped activity keeps its calendar month; impossible stamped days do not', function () {
    const rows = [
      { type: 'income', amount: 100, date: '2026-08-01T00:00:00Z' },
      { type: 'expense', amount: 25, date: '2026-10-15 18:45' },
      { type: 'income', amount: 75, date: '2026-09-31T00:00:00' }
    ];
    const summary = M.cashflowCoverage(rows, opts);
    eq(summary.coverage, 2);
    eq(summary.complete, false);
    return '2 stamped months · impossible 31 Sep ignored';
  });

  check('cashflowCoverage fails soft on invalid options.today', function () {
    const rows = [{ type: 'income', amount: 100, date: '2026-10-01' }];
    const badOptions = [
      undefined,
      null,
      {},
      { today: '' },
      { today: '2026-11-15T00:00:00' },
      { today: '2026-02-30' },
      { today: '2026-13-01' },
      { today: 20261115 },
      new Proxy({}, { get() { throw new Error('today getter'); } })
    ];
    for (const bad of badOptions) {
      const summary = M.cashflowCoverage(rows, bad);
      eq(summary.coverage, 0);
      eq(summary.complete, false);
    }
    return badOptions.length + ' invalid reference days yield zero coverage';
  });

  check('cashflowCoverage survives hostile rows without leaking content', function () {
    const secret = 'TOPSECRET-COVERAGE-NEXT-66';
    const hostileRows = new Proxy([], {
      get(target, prop) {
        if (prop === 'length') return 3;
        if (prop === '0') return { get type() { throw new Error(secret); },
          get amount() { throw new Error(secret); }, get date() { throw new Error(secret); } };
        if (prop === '1') return new Proxy({}, { get() { throw new Error(secret); } });
        if (prop === '2') return { type: 'income', amount: 100,
          date: '2026-10-01T' + secret, note: secret, category: secret, id: secret };
        return Reflect.get(target, prop);
      }
    });
    const direct = M.cashflowCoverage(hostileRows, opts);
    const wrapped = M.cashflowCoverage({ transactions: hostileRows }, opts);
    eq(direct.coverage, 1);
    eq(direct.complete, false);
    eq(wrapped.coverage, 1);
    eq(wrapped.complete, false);
    const revocable = Proxy.revocable({ type: 'income', amount: 100, date: '2026-08-01' }, {});
    const revokedProxy = revocable.proxy;
    revocable.revoke();
    const withRevoked = M.cashflowCoverage([revokedProxy,
      { type: 'income', amount: 1, date: '2026-09-01' }], opts);
    eq(withRevoked.coverage, 1);
    const text = JSON.stringify([direct, wrapped, withRevoked]);
    if (text.indexOf(secret) >= 0) throw new Error('record content leaked');
    return 'no leaks';
  });

  check('every href is allowlisted', function () {
    const cards = Object.keys(scenarios).reduce((all, key) => all.concat(scenarios[key]), []);
    for (const card of cards) {
      if (!M.SAFE_HREFS.has(card.href)) throw new Error('unsafe href ' + card.href);
    }
    return cards.length + ' hrefs checked';
  });

  check('hostile getters, proxies and bad numeric strings leak no content', function () {
    const secret = 'TOPSECRET-OVERVIEW-NEXT-66';
    const hostileRows = new Proxy([], {
      get(target, prop) {
        if (prop === 'length') return 2;
        if (prop === '0') return { get type() { throw new Error(secret); },
          get amount() { throw new Error(secret); }, get date() { throw new Error(secret); } };
        if (prop === '1') return new Proxy({}, { get() { throw new Error(secret); } });
        return Reflect.get(target, prop);
      }
    });
    const hostileInput = new Proxy({}, {
      get(target, prop) {
        if (prop === 'accounts') return [{}];
        if (prop === 'transactions') return hostileRows;
        if (prop === 'cashflow') return new Proxy({}, { get() { throw new Error(secret); } });
        throw new Error(secret);
      }
    });
    const safe = M.select(hostileInput, opts);
    eq(safe[0].id, 'firstTransaction');
    const bad = M.select({ accounts: [account], transactions: [
      { type: 'income', amount: 'not-a-number', date: '2026-10-01' },
      { type: 'expense', amount: '0', date: '2026-10-02' },
      { type: 'income', amount: 1, date: '2026-13-01' },
      { type: 'income', amount: 1, date: 'not-a-date' }
    ] }, opts);
    eq(bad[0].id, 'firstTransaction');
    const text = JSON.stringify(safe.concat(bad));
    if (text.indexOf(secret) >= 0 || text.indexOf('XYZ') >= 0 || text.indexOf('100') >= 0) {
      throw new Error('record content leaked');
    }
    return 'no leaks';
  });

  check('cards and arrays are frozen with only the five fixed fields', function () {
    const all = Object.keys(scenarios).reduce((out, key) => out.concat(scenarios[key]), []);
    for (const card of all) {
      if (!Object.isFrozen(card)) throw new Error('card not frozen');
      eq(Object.keys(card).sort().join(','), 'cta,detail,href,id,title,why');
    }
    for (const cards of Object.values(scenarios)) {
      if (!Object.isFrozen(cards)) throw new Error('array not frozen');
      if (cards.length > 2) throw new Error('more than two cards');
    }
    return all.length + ' frozen cards';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
