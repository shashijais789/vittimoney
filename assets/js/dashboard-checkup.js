// dashboard-checkup.js — read-only, on-device transaction review prompts.
// VMTransactionCheckup builds the prompts from records this browser already
// holds; this module only reads transactions through DataProvider, renders the
// allowlisted fields and reacts to local change events. No writes, no network,
// no analytics and no console logging.

(function () {
  'use strict';

  const EMPTY = 'No transaction check-up items right now. We only flag clear, reviewable cases.';
  const UNAVAILABLE = 'Transaction check-up is unavailable right now.';
  const SAFE_HREFS = new Set(['#transactionsSection', '#outlookSection']);
  const ACTIONS = {
    '#transactionsSection': 'Review',
    '#outlookSection': 'Review'
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function pad(value) { return String(value).padStart(2, '0'); }

  // The pure module has no clock: the UI owns today's date and passes it in.
  function localIso(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function readableDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? '' : value));
    if (!match) return '—';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return '—';
    return day + ' ' + MONTHS[month - 1] + ' ' + year;
  }

  function formattedMoney(value) {
    const number = Number(value);
    const safe = Number.isFinite(number) ? number : 0;
    return window.VittiCurrency.formatINR(safe);
  }

  function total(value, fallback) {
    const number = Math.round(Number(value));
    return Number.isFinite(number) && number >= 0 ? number : fallback;
  }

  function statusText(meta, duplicateShown, staleShown) {
    const duplicateTotal = Math.max(total(meta && meta.duplicateCount, duplicateShown), duplicateShown);
    const staleTotal = Math.max(total(meta && meta.staleCount, staleShown), staleShown);
    const duplicateWord = duplicateTotal === 1 ? 'possible duplicate' : 'possible duplicates';
    const staleWord = staleTotal === 1 ? 'stale recurring item' : 'stale recurring items';
    let text = duplicateTotal + ' ' + duplicateWord + ' · ' +
      staleTotal + ' ' + staleWord + ' · local only';
    const duplicateTruncated = !!(meta && meta.duplicateTruncated);
    const staleTruncated = !!(meta && meta.staleTruncated);
    if (duplicateTruncated || staleTruncated) {
      const shown = [];
      if (duplicateTruncated) {
        shown.push('first ' + duplicateShown + ' possible duplicate' +
          (duplicateShown === 1 ? '' : 's'));
      }
      if (staleTruncated) {
        shown.push('first ' + staleShown + ' stale recurring item' +
          (staleShown === 1 ? '' : 's'));
      }
      text += ' · truncated: showing ' + shown.join(' and ') + ' only';
    }
    return text;
  }

  // Build a display-only copy: only the five contract fields ever reach the
  // DOM. Anything else on a prompt (notes, accounts, ids, profile fields) is
  // discarded here rather than escaped and shown.
  function displayItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const href = SAFE_HREFS.has(raw.href) ? raw.href : '';
    const category = raw.category == null || String(raw.category).trim() === ''
      ? 'Uncategorised' : String(raw.category).trim();
    const reason = raw.reason == null || String(raw.reason).trim() === ''
      ? 'Review this record in your saved transactions.' : String(raw.reason).trim();
    return {
      category,
      amount: formattedMoney(raw.amount),
      date: readableDate(raw.date),
      reason,
      href
    };
  }

  function renderList(host, items) {
    if (!items.length) {
      host.innerHTML = '<p class="empty-state">' + escapeHtml(EMPTY) + '</p>';
      return;
    }
    host.innerHTML = items.map((item) => {
      let action = '';
      if (item.href) {
        const label = ACTIONS[item.href] + ': ' + item.category + ' · ' +
          item.amount + ' · ' + item.date;
        action = '<a class="card-link checkup-action" href="' + escapeHtml(item.href) +
          '" aria-label="' + escapeHtml(label) + '">' +
          escapeHtml(ACTIONS[item.href]) + '</a>';
      }
      return '<div class="checkup-item">' +
        '<div class="checkup-body">' +
        '<strong class="checkup-category">' + escapeHtml(item.category) + '</strong>' +
        '<span class="checkup-meta">' + escapeHtml(item.amount) + ' · ' +
        escapeHtml(item.date) + '</span>' +
        '<p class="checkup-reason">' + escapeHtml(item.reason) + '</p>' +
        '</div>' + action + '</div>';
    }).join('');
  }

  function renderUnavailable(list, status) {
    if (list) list.innerHTML = '<p class="error" role="alert">' + escapeHtml(UNAVAILABLE) + '</p>';
    if (status) status.textContent = 'Unavailable · local only';
  }

  async function refresh() {
    const list = document.getElementById('checkupList');
    const status = document.getElementById('checkupStatus');
    if (!list || !status) return;
    const sequence = ++refresh.seq;

    try {
      const engine = window.VMTransactionCheckup;
      const currency = window.VittiCurrency;
      if (!engine || typeof engine.build !== 'function' ||
          !window.DataProvider || typeof window.DataProvider.listTransactions !== 'function' ||
          !currency || typeof currency.formatINR !== 'function') {
        renderUnavailable(list, status);
        return;
      }

      const transactions = await window.DataProvider.listTransactions();
      if (sequence !== refresh.seq) return;
      const source = Array.isArray(transactions) ? transactions : [];

      let recurring = [];
      const cashflow = window.VMCashflow;
      if (cashflow && typeof cashflow.detectRecurring === 'function') {
        try {
          const detected = cashflow.detectRecurring(source);
          if (Array.isArray(detected)) recurring = detected;
        } catch (failure) {
          recurring = [];
        }
      }

      const result = engine.build({ transactions: source, recurring }, {
        today: localIso(new Date())
      });
      if (sequence !== refresh.seq) return;
      if (!result || !Array.isArray(result.duplicates) ||
          !Array.isArray(result.staleRecurring)) {
        throw new Error('Invalid transaction check-up result');
      }

      const duplicates = result.duplicates.map(displayItem).filter(Boolean);
      const staleRecurring = result.staleRecurring.map(displayItem).filter(Boolean);
      renderList(list, duplicates.concat(staleRecurring));
      status.textContent = statusText(result.meta, duplicates.length, staleRecurring.length);
    } catch (failure) {
      if (sequence === refresh.seq) renderUnavailable(list, status);
    } finally {
      if (sequence === refresh.seq) {
        document.dispatchEvent(new Event('vm:checkup-refreshed'));
      }
    }
  }
  refresh.seq = 0;

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !document.getElementById('checkupList')) return;

    document.addEventListener('vm:transactions-changed', refresh);
    window.addEventListener('vitti-currency-change', refresh);
    await refresh();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
