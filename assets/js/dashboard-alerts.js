// dashboard-alerts.js — local-only planning alerts for the encrypted dashboard.
// VMAlerts collects the signals from records already saved on this device; this
// module only renders them. No alert text, action or error leaves the browser.

(function () {
  'use strict';

  const TYPES = new Set(['budget', 'cashflow', 'spike', 'goal']);
  const SEVERITIES = new Set(['critical', 'warn']);
  const SAFE_HREFS = new Set([
    '#budgetSection', '#outlookSection', '#spendingSection', '#goalsSection'
  ]);
  const ACTION_LABELS = {
    budget: 'Review budget alert',
    cashflow: 'Review cash-flow alert',
    spike: 'Review spending alert',
    goal: 'Review goal alert'
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function isoMonth(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  }

  function formatDate(value) {
    const date = value instanceof Date && !Number.isNaN(value.getTime()) ? value : new Date();
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  function fallbackMoney(value) {
    return '₹' + (Number(value) || 0).toLocaleString('en-IN');
  }

  function formatMoney(value) {
    if (window.VittiCurrency && typeof window.VittiCurrency.formatINR === 'function') {
      return window.VittiCurrency.formatINR(value);
    }
    return fallbackMoney(value);
  }

  function renderAlerts(host, alerts) {
    if (!alerts.length) {
      host.innerHTML = '<p class="empty-state">No alerts right now. We’ll flag budget pressure, low-balance dates, category spikes and off-pace goals here.</p>';
      return;
    }

    host.innerHTML = alerts.map((alert) => {
      const item = alert || {};
      const type = TYPES.has(item.type) ? item.type : 'cashflow';
      const severity = SEVERITIES.has(item.severity) ? item.severity : 'warn';
      const href = SAFE_HREFS.has(item.href) ? item.href : '#alertsSection';
      const rawTitle = item.title == null || item.title === '' ? 'Review this alert' : String(item.title);
      const title = escapeHtml(rawTitle);
      const detail = escapeHtml(item.detail || '');
      const action = escapeHtml(item.actionLabel || 'Review');
      // Include the alert title so a screen-reader links list is unambiguous
      // when more than one alert shares the same destination.
      const label = escapeHtml(ACTION_LABELS[type] + ': ' + rawTitle);
      return '<div class="alert-item" data-type="' + type + '" data-severity="' + severity + '">' +
        '<span class="alert-dot" aria-hidden="true"></span>' +
        '<div class="alert-body"><strong>' + title + '</strong>' +
        '<p class="dash-card-sub">' + detail + '</p></div>' +
        '<a class="card-link alert-action" href="' + escapeHtml(href) + '" aria-label="' + label + '">' +
        action + '</a></div>';
    }).join('');
  }

  function renderError(host) {
    host.innerHTML = '<p class="error" role="alert">Alerts could not be calculated from your saved records.</p>';
  }

  // The nav badge is a live count of what needs attention, not a read/unread
  // marker: nothing is dismissed here and the alert list keeps its own state.
  // `total` is null when the count could not be calculated, so a failure never
  // reads as an all-clear.
  function publishBadge(total) {
    const badge = document.getElementById('navAlertBadge');
    if (!badge) return;
    const wrap = badge.closest('.nav-dropdown-wrap');
    const link = wrap ? wrap.querySelector('a[data-vm-nav="top"]') : null;
    const count = Number(total);
    if (Number.isFinite(count) && count > 0) {
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.hidden = false;
      if (link) {
        link.setAttribute('aria-label', 'Dashboard, ' + count + ' ' +
          (count === 1 ? 'alert needs attention' : 'alerts need attention'));
      }
      return;
    }
    badge.textContent = '';
    badge.hidden = true;
    if (link) link.setAttribute('aria-label', 'Dashboard');
  }

  async function refresh() {
    const list = document.getElementById('alertsList');
    const count = document.getElementById('alertsCount');
    const updated = document.getElementById('alertsUpdated');
    if (!window.VMAlerts || typeof window.VMAlerts.collect !== 'function') return;

    try {
      const today = new Date();
      const month = window.VMBudgetMath && typeof window.VMBudgetMath.monthKey === 'function'
        ? window.VMBudgetMath.monthKey(today)
        : isoMonth(today);
      const [transactions, accounts, loans, goals, budget] = await Promise.all([
        DataProvider.listTransactions(),
        DataProvider.listAccounts(),
        DataProvider.listLoans(),
        DataProvider.listGoals(),
        DataProvider.getBudget(month)
      ]);

      const options = {
        budgetPct: 80,
        spikeRatio: 2,
        minSpikeAmount: 1000,
        lookbackMonths: 3,
        lowBalanceDays: 14,
        forecastDays: 90,
        formatMoney: formatMoney
      };
      const result = await window.VMAlerts.collect({
        transactions, accounts, loans, goals, budget, today
      }, options);

      const alerts = Array.isArray(result && result.alerts) ? result.alerts : [];
      const critical = alerts.filter((alert) => alert && alert.severity === 'critical').length;
      const reported = Number(result && result.count);
      const total = Number.isFinite(reported) ? reported : alerts.length;

      if (list) renderAlerts(list, alerts);
      if (count) {
        count.textContent = total > 0
          ? total + (total === 1 ? ' alert' : ' alerts') +
            (critical > 0 ? ' · ' + critical + ' urgent' : '') + ' · local only'
          : 'All clear · local only';
      }
      if (updated) {
        updated.textContent = 'Updated ' + formatDate(
          result && result.generatedAt ? new Date(result.generatedAt + 'T00:00:00') : today
        );
      }
      publishBadge(total);
    } catch (error) {
      if (list) renderError(list);
      if (count) count.textContent = 'Unavailable · local only';
      if (updated) updated.textContent = 'Updated —';
      publishBadge(null);
    } finally {
      document.dispatchEvent(new Event('vm:alerts-refreshed'));
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (error) { ready = false; }
    // The nav badge needs the count on every signed-in page, including
    // Accounts and Planner, which do not render the alerts list.
    if (ready !== true) return;

    [
      'vm:transactions-changed',
      'vm:records-changed',
      'vm:holdings-changed',
      'vm:budget-changed'
    ].forEach((name) => document.addEventListener(name, refresh));

    if (window.VittiCurrency && typeof window.VittiCurrency.onChange === 'function') {
      window.VittiCurrency.onChange(refresh);
    }
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
