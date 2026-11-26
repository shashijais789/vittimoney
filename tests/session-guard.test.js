// Pure session-guard decision-table tests. Every fact is injected; the suite
// never reads the real clock, storage, network or any profile data, and only
// writes text into the harness summary/results.
(function () {
  'use strict';

  const results = [];
  function check(name, fn) {
    try {
      const detail = fn();
      results.push({ name: name, ok: true, detail: detail || '' });
    } catch (e) {
      results.push({ name: name, ok: false, detail: e.message });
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

  const G = window.VMSessionGuard;
  const DECISIONS = ['none', 'redirect'];

  // Every call is funnelled through this guard so "only 'none' or 'redirect'"
  // is enforced for the whole suite, including hostile inputs.
  function decide(input) {
    ok(Boolean(G) && typeof G.decide === 'function', 'window.VMSessionGuard.decide is missing');
    let output;
    try {
      output = G.decide(input);
    } catch (e) {
      throw new Error('decide threw: ' + e.message);
    }
    ok(DECISIONS.indexOf(output) !== -1, 'unexpected decision type: ' + typeof output);
    return output;
  }

  function fields(overrides) {
    return Object.assign({
      persisted: true,
      requiresAuth: true,
      hasSession: true,
      loggedIn: true,
      pageEpoch: 'epoch-alpha',
      currentEpoch: 'epoch-alpha',
      lastActivity: 1000,
      now: 1200,
      idleMs: 500
    }, overrides || {});
  }
  function hostileField(key, input) {
    const target = input || fields();
    Object.defineProperty(target, key, {
      get: function () { throw new Error('hostile ' + key); }
    });
    return target;
  }

  check('frozen namespace exposes exactly decide', function () {
    ok(Boolean(G), 'window.VMSessionGuard is missing');
    ok(Object.isFrozen(G), 'namespace is not frozen');
    eq(JSON.stringify(Object.keys(G)), JSON.stringify(['decide']));
    eq(typeof G.decide, 'function');
    const descriptor = Object.getOwnPropertyDescriptor(G, 'decide');
    ok(Boolean(descriptor) && descriptor.writable === false && descriptor.configurable === false,
      'decide is not read-only');
    return 'Object.freeze({ decide })';
  });

  check('non-persisted inputs always return none', function () {
    [undefined, null, false, 0, 1, '', 'true'].forEach(function (value) {
      eq(decide(fields({ persisted: value })), 'none');
    });
    eq(decide({}), 'none');
    eq(decide(Object.create(null)), 'none');
    return 'false, missing, primitive and empty inputs ignored';
  });

  check('public pages always return none even with broken session facts', function () {
    [undefined, null, false, 0, 'true'].forEach(function (value) {
      eq(decide(fields({ requiresAuth: value })), 'none');
    });
    eq(decide(fields({
      requiresAuth: false, hasSession: false, loggedIn: false,
      pageEpoch: 'epoch-alpha', currentEpoch: 'epoch-beta',
      lastActivity: 0, now: 9999999, idleMs: 1
    })), 'none');
    return 'requiresAuth !== true short-circuits to none';
  });

  check('persisted protected page with no session redirects', function () {
    [undefined, null, false, 0, 1, '', 'yes'].forEach(function (value) {
      eq(decide(fields({ hasSession: value })), 'redirect');
    });
    return 'all non-true hasSession values redirect';
  });

  check('persisted protected page that is logged out redirects', function () {
    [undefined, null, false, 0, '', 'true'].forEach(function (value) {
      eq(decide(fields({ loggedIn: value })), 'redirect');
    });
    return 'all non-true loggedIn values redirect';
  });

  check('a fully valid protected restore stays with none', function () {
    eq(decide(fields()), 'none');
    return 'persisted · protected · session · matching epoch · fresh idle';
  });

  check('epoch mismatch redirects', function () {
    eq(decide(fields({ pageEpoch: 'epoch-alpha', currentEpoch: 'epoch-beta' })), 'redirect');
    eq(decide(fields({ pageEpoch: 'tab-one', currentEpoch: 'tab-two' })), 'redirect');
    return 'different non-empty epoch strings redirect';
  });

  check('matching epochs return none', function () {
    eq(decide(fields({ pageEpoch: 'same-token', currentEpoch: 'same-token' })), 'none');
    eq(decide(fields({ pageEpoch: ' padded-token ', currentEpoch: ' padded-token ' })), 'none');
    return 'equal non-empty epoch strings do not redirect';
  });

  check('missing, blank and non-string epochs fail soft', function () {
    [undefined, null, '', '   ', '\t\n ', 42, false, {}, []].forEach(function (value) {
      eq(decide(fields({ pageEpoch: value })), 'none');
      eq(decide(fields({ currentEpoch: value })), 'none');
      eq(decide(fields({ pageEpoch: value, currentEpoch: value })), 'none');
    });
    return 'no epoch comparison without two non-blank strings';
  });

  check('idle expiry redirects when the injected gap exceeds idleMs', function () {
    eq(decide(fields({ lastActivity: 1000, now: 2000, idleMs: 500 })), 'redirect');
    eq(decide(fields({ lastActivity: 0, now: 1800001, idleMs: 1800000 })), 'redirect');
    return 'strict > idleMs redirects';
  });

  check('fresh and exactly-at-boundary activity return none', function () {
    eq(decide(fields({ lastActivity: 1000, now: 1200, idleMs: 500 })), 'none');
    eq(decide(fields({ lastActivity: 1000, now: 1499, idleMs: 500 })), 'none');
    eq(decide(fields({ lastActivity: 1000, now: 1500, idleMs: 500 })), 'none');
    return 'fresh · just inside · exactly equal';
  });

  check('invalid idle fields fail soft to none', function () {
    [undefined, null, NaN, Infinity, -Infinity, '1000', '', true, {}, []].forEach(function (value) {
      eq(decide(fields({ lastActivity: value })), 'none');
      eq(decide(fields({ now: value })), 'none');
      eq(decide(fields({ idleMs: value })), 'none');
    });
    return 'non-finite or non-number idle facts never redirect';
  });

  check('throwing getters on every injected field never throw', function () {
    const input = fields();
    [
      'persisted', 'requiresAuth', 'hasSession', 'loggedIn',
      'pageEpoch', 'currentEpoch', 'lastActivity', 'now', 'idleMs'
    ].forEach(function (key) { hostileField(key, input); });
    eq(decide(input), 'none');
    return 'hostile persisted getter fails closed to none without throwing';
  });

  check('hostile proxies and primitives never throw', function () {
    const proxy = new Proxy({}, {
      get: function () { throw new Error('hostile proxy'); }
    });
    eq(decide(proxy), 'none');
    [undefined, null, 0, 'true', true, [], function () {}].forEach(function (value) {
      eq(decide(value), 'none');
    });
    return 'hostile proxy and primitives yield only none';
  });

  check('one throwing field at a time keeps the documented rule', function () {
    eq(decide(hostileField('persisted')), 'none');
    eq(decide(hostileField('requiresAuth')), 'none');
    eq(decide(hostileField('hasSession')), 'redirect');
    eq(decide(hostileField('loggedIn')), 'redirect');
    ['pageEpoch', 'currentEpoch', 'lastActivity', 'now', 'idleMs'].forEach(function (key) {
      eq(decide(hostileField(key)), 'none');
    });
    return 'session facts redirect · gate and weak facts fail soft';
  });

  check('no caller string, date, name, id or amount is echoed', function () {
    const sensitive = {
      note: 'TOPSECRET-note-9911',
      profileName: 'TOPSECRET-profile-8822',
      id: 'TOPSECRET-id-7733',
      amount: 'TOPSECRET-amount-6644',
      caller: 'TOPSECRET-caller-5555',
      date: 'TOPSECRET-date-4466',
      email: 'TOPSECRET-email-3377',
      epoch: 'TOPSECRET-epoch-2288'
    };
    const needles = Object.keys(sensitive).map(function (key) { return sensitive[key]; });
    [fields(Object.assign({
      pageEpoch: sensitive.epoch, currentEpoch: sensitive.epoch
    }, sensitive)), fields(Object.assign({
      hasSession: false, pageEpoch: sensitive.epoch, currentEpoch: sensitive.epoch
    }, sensitive))].forEach(function (input) {
      const output = decide(input);
      needles.forEach(function (needle) {
        ok(output.indexOf(needle) === -1, 'sensitive value leaked: ' + needle);
      });
    });
    eq(decide(fields(Object.assign({
      pageEpoch: sensitive.epoch, currentEpoch: sensitive.epoch
    }, sensitive))), 'none');
    eq(decide(fields(Object.assign({
      hasSession: false, pageEpoch: sensitive.epoch, currentEpoch: sensitive.epoch
    }, sensitive))), 'redirect');
    return 'fixed strings only · no injected value echoed';
  });

  check('decide does not mutate the injected fields', function () {
    const input = fields({ note: 'leave-me-alone', persisted: true });
    const before = JSON.stringify(input);
    eq(decide(input), 'none');
    eq(JSON.stringify(input), before);
    return 'input object unchanged';
  });

  check('the same input always yields the same fixed decision', function () {
    const input = fields({ pageEpoch: 'epoch-alpha', currentEpoch: 'epoch-beta' });
    const first = decide(input);
    eq(first, 'redirect');
    eq(decide(input), first);
    eq(decide(input), first);
    return 'repeatable redirect · no state leak';
  });

  eq(results.length, 18);
  const passed = results.filter(function (result) { return result.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (result) {
    return '<p><strong style="color:var(--' + (result.ok ? 'positive' : 'negative') + ')">' +
      (result.ok ? 'PASS' : 'FAIL') + '</strong> · ' + result.name + '<br><span class="dash-card-sub">' +
      result.detail + '</span></p>';
  }).join('');
})();
