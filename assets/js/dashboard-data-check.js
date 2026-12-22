// dashboard-data-check.js — read-only, on-device data check view.
// VMDataCheck does the record review from data already decrypted on this
// device; this module only reads the four DataProvider list methods, renders
// allowlisted fields and listens for local change events. No writes, no
// network, no analytics and no console logging.

(function () {
  'use strict';

  const UNAVAILABLE = 'Data check is unavailable right now.';
  const UNAVAILABLE_STATUS = 'Unavailable · local only';
  const MAX_FINDINGS = 5;
  const SAFE_TARGETS = Object.freeze({
    transactions: '#transactionsSection',
    data: '#dataSection',
    overview: '#overviewSection'
  });
  const READ_METHODS = [
    'listAccounts', 'listTransactions', 'listImportBatches', 'listNetWorthHistory'
  ];

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function text(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function count(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.floor(parsed);
  }

  function checkedCount(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.floor(parsed);
  }

  // The pure module has no clock: the UI owns today's date and passes it in.
  function pad(value) { return String(value).padStart(2, '0'); }

  function localIso(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  // Only the three documented in-page hashes may become links. Every other
  // target (including a future or hostile value) renders as a plain row.
  function safeHref(target) {
    const key = text(target);
    return Object.prototype.hasOwnProperty.call(SAFE_TARGETS, key) ? SAFE_TARGETS[key] : '';
  }

  function findingsHtml(findings, message) {
    const shown = findings.slice(0, MAX_FINDINGS);
    if (!shown.length) {
      return '<li class="empty-state">' + escapeHtml(message) + '</li>';
    }
    return shown.map((finding) => {
      const reason = text(finding && finding.reason);
      const amount = count(finding && finding.count);
      const noun = amount === 1 ? 'record' : 'records';
      const label = 'Review prompt: ' + reason + ' · ' + amount + ' ' + noun;
      const href = safeHref(finding && finding.target);
      const action = href
        ? '<a class="data-check-action" href="' + escapeHtml(href) + '">Review</a>'
        : '';
      return '<li class="data-check-finding" aria-label="' + escapeHtml(label) + '">' +
        '<span class="data-check-reason">' + escapeHtml(reason) + '</span>' +
        '<span class="data-check-count">' + escapeHtml(amount + ' ' + noun) + '</span>' +
        action + '</li>';
    }).join('');
  }

  function noteHtml(result) {
    const checked = checkedCount(result.checked);
    let note = 'Checked ' + checked + (checked === 1 ? ' record.' : ' records.')
      + ' Counts accounts, transactions and snapshots.';
    if (result.truncated === true) note += ' Showing first ' + MAX_FINDINGS + '.';
    return escapeHtml(note);
  }

  function setValue(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  }

  function setHtml(id, html) {
    const node = document.getElementById(id);
    if (node) node.innerHTML = html;
  }

  function render(result) {
    const message = text(result.message);
    setValue('dataCheckStatus', message);
    setValue('dataCheckError', '');
    setHtml('dataCheckFindings', findingsHtml(result.findings, message));
    setHtml('dataCheckNote', noteHtml(result));
  }

  function renderUnavailable() {
    setValue('dataCheckStatus', UNAVAILABLE_STATUS);
    setValue('dataCheckError', UNAVAILABLE);
    setHtml('dataCheckFindings', '');
    setHtml('dataCheckNote', '');
  }

  async function refresh() {
    if (!document.getElementById('dataCheckFindings')) return;
    const sequence = ++refresh.seq;

    try {
      const engine = window.VMDataCheck;
      const provider = window.DataProvider;
      if (!engine || typeof engine.build !== 'function' || !provider ||
          READ_METHODS.some((name) => typeof provider[name] !== 'function')) {
        renderUnavailable();
        return;
      }

      const [accounts, transactions, importBatches, netWorthHistory] = await Promise.all([
        provider.listAccounts(),
        provider.listTransactions(),
        provider.listImportBatches(),
        provider.listNetWorthHistory()
      ]);
      if (sequence !== refresh.seq) return;

      const result = engine.build({
        accounts: Array.isArray(accounts) ? accounts : [],
        transactions: Array.isArray(transactions) ? transactions : [],
        importBatches: Array.isArray(importBatches) ? importBatches : [],
        netWorthHistory: Array.isArray(netWorthHistory) ? netWorthHistory : []
      }, { today: localIso(new Date()) });
      if (sequence !== refresh.seq) return;

      if (!result || typeof result !== 'object' || !Array.isArray(result.findings)) {
        throw new Error('Invalid data check result');
      }
      render(result);
    } catch (failure) {
      if (sequence === refresh.seq) renderUnavailable();
    } finally {
      if (sequence === refresh.seq) {
        document.dispatchEvent(new Event('vm:data-check-refreshed'));
      }
    }
  }
  refresh.seq = 0;

  async function init() {
    let ready = false;
    try { ready = await window.AppReady; } catch (failure) { ready = false; }
    if (ready !== true) return;
    if (document.readyState === 'loading') {
      await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    }
    if (!document.getElementById('dataCheckFindings')) return;

    document.addEventListener('vm:transactions-changed', refresh);
    document.addEventListener('vm:accounts-changed', refresh);
    document.addEventListener('vm:imports-changed', refresh);
    window.addEventListener('vitti-currency-change', refresh);
    await refresh();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
