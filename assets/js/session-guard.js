// session-guard.js — pure decision helper for restored protected pages.
//
// Callers read their own facts and hand them in as plain data. This module
// never touches storage, the DOM, timers or the clock, and every field read is
// wrapped so a hostile getter or proxy can only yield "unknown", never throw.
(function () {
  'use strict';

  function read(input, key) {
    try {
      if (input === null || input === undefined) return undefined;
      return input[key];
    } catch (e) {
      return undefined;
    }
  }

  function hasText(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function decide(input) {
    const persisted = read(input, 'persisted');
    const requiresAuth = read(input, 'requiresAuth');
    if (persisted !== true || requiresAuth !== true) return 'none';

    const hasSession = read(input, 'hasSession');
    const loggedIn = read(input, 'loggedIn');
    if (hasSession !== true || loggedIn !== true) return 'redirect';

    const pageEpoch = read(input, 'pageEpoch');
    const currentEpoch = read(input, 'currentEpoch');
    if (hasText(pageEpoch) && hasText(currentEpoch) && pageEpoch !== currentEpoch) return 'redirect';

    const lastActivity = read(input, 'lastActivity');
    const now = read(input, 'now');
    const idleMs = read(input, 'idleMs');
    if (isFiniteNumber(lastActivity) && isFiniteNumber(now) && isFiniteNumber(idleMs) &&
        now - lastActivity > idleMs) {
      return 'redirect';
    }

    return 'none';
  }

  window.VMSessionGuard = Object.freeze({ decide });
})();
