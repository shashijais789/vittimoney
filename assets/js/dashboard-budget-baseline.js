// dashboard-budget-baseline.js — read-only budget starting point for the
// encrypted dashboard. VMBudgetBaseline does the arithmetic from transactions
// already decrypted on this device; this module only reads
// DataProvider.listTransactions(), renders fixed labels and listens for local
// changes. No writes, no network, no analytics and no console logging.
// Applying only announces a prefill event: the existing Save button remains
// the single point at which anything is stored.

(function () {
  'use strict';

  const CATEGORIES = [
    { key: 'food', label: 'Food & dining' },
    { key: 'transport', label: 'Transport' },
    { key: 'shopping', label: 'Shopping' },
    { key: 'bills', label: 'Bills & utilities' },
    { key: 'health', label: 'Health' },
    { key: 'entertainment', label: 'Entertainment' },
    { key: 'other', label: 'Other' }
  ];
  const NO_HISTORY = 'Not enough history for a starting point.';
  const COMPLETE = 'Recorded average from three complete months. A starting point you choose, not a target or advice.';
  const FIXED_MESSAGES = new Set([
    NO_HISTORY,
    COMPLETE,
    'Building history — 1 of 3 complete months.',
    'Building history — 2 of 3 complete months.'
  ]);

  let pendingLimits = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function number(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function round2(value) {
    if (!Number.isFinite(value)) return 0;
    const rounded = Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100;
    return value < 0 ? -rounded : rounded;
  }

  function money(value) {
    return window.VittiCurrency.formatINR(number(value));
  }

  function pad(value) { return String(value).padStart(2, '0'); }

  // The pure module has no clock: the UI owns today's local date and passes it
  // in once for the lifetime of this page.
  function localIso(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function messageFor(coverage) {
    if (coverage === 3) return COMPLETE;
    if (coverage === 0) return NO_HISTORY;
    return 'Building history — ' + coverage + ' of 3 complete months.';
  }

  function categoriesFrom(result) {
    const rows = Array.isArray(result.categories) ? result.categories : [];
    return CATEGORIES.map(function (allowed) {
      const found = rows.find((row) => row && row.key === allowed.key);
      const average = found ? round2(number(found.average)) : 0;
      return { key: allowed.key, label: allowed.label, average: average > 0 ? average : 0 };
    });
  }

  function limitsFrom(categories) {
    const limits = {};
    categories.forEach(function (category) {
      const value = round2(number(category.average));
      if (Number.isFinite(value) && value > 0) limits[category.key] = value;
    });
    return limits;
  }

  function rowsHtml(categories) {
    return categories.filter((category) => category.average > 0).map(function (category) {
      return '<div class="budget-baseline-row" role="listitem">' +
        '<span class="budget-baseline-label">' + escapeHtml(category.label) + '</span>' +
        '<span class="budget-baseline-amount">' + escapeHtml(money(category.average)) + '</span>' +
        '</div>';
    }).join('');
  }

  function hide(host) {
    pendingLimits = null;
    if (!host) return;
    host.hidden = true;
    const list = document.getElementById('budgetBaselineList');
    const apply = document.getElementById('budgetBaselineApply');
    if (list) { list.hidden = true; list.innerHTML = ''; }
    if (apply) apply.hidden = true;
  }

  function render(result) {
    const host = document.getElementById('budgetBaseline');
    const message = document.getElementById('budgetBaselineMessage');
    const list = document.getElementById('budgetBaselineList');
    const apply = document.getElementById('budgetBaselineApply');
    if (!host || !message || !list || !apply || !result || typeof result !== 'object') {
      hide(host);
      return;
    }

    const coverage = result.coverage;
    if (!Number.isInteger(coverage) || coverage < 0 || coverage > 3) {
      hide(host);
      return;
    }
    const complete = coverage === 3;
    const categories = categoriesFrom(result);
    const text = FIXED_MESSAGES.has(result.message) ? result.message : messageFor(coverage);

    host.hidden = false;
    message.textContent = text;
    pendingLimits = complete ? limitsFrom(categories) : null;
    list.className = 'budget-baseline-list';
    list.innerHTML = complete ? rowsHtml(categories) : '';
    list.hidden = !complete;
    apply.hidden = !complete;
    apply.textContent = 'Use these amounts';
  }

  async function refresh(today) {
    const host = document.getElementById('budgetBaseline');
    if (!host) return;
    const sequence = ++refresh.seq;

    try {
      const engine = window.VMBudgetBaseline;
      const provider = window.DataProvider;
      const currency = window.VittiCurrency;
      if (!engine || typeof engine.build !== 'function' ||
          !provider || typeof provider.listTransactions !== 'function' ||
          !currency || typeof currency.formatINR !== 'function') {
        if (sequence === refresh.seq) hide(host);
        return;
      }
      const transactions = await provider.listTransactions();
      if (sequence !== refresh.seq) return;
      const result = engine.build(transactions, { today });
      if (sequence !== refresh.seq) return;
      if (!result || typeof result !== 'object') throw new Error('Invalid budget baseline result');
      render(result);
    } catch (failure) {
      if (sequence === refresh.seq) hide(host);
    }
  }
  refresh.seq = 0;

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true) return;
    if (document.readyState === 'loading') {
      await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    }
    const host = document.getElementById('budgetBaseline');
    if (!host) return;

    // One clock read for this page: the pure module decides which three
    // calendar months are complete relative to that local day.
    const today = localIso(new Date());

    const apply = document.getElementById('budgetBaselineApply');
    if (apply) {
      apply.addEventListener('click', function () {
        if (!pendingLimits) return;
        const limits = limitsFrom(CATEGORIES.map(function (category) {
          return { key: category.key, average: pendingLimits[category.key] };
        }));
        document.dispatchEvent(new CustomEvent('vm:budget-prefill', { detail: { limits } }));
      });
    }

    document.addEventListener('vm:transactions-changed', function () { refresh(today); });
    if (window.VittiCurrency && typeof window.VittiCurrency.onChange === 'function') {
      window.VittiCurrency.onChange(function () { refresh(today); });
    }
    await refresh(today);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
