// dashboard-cashflow-health.js — read-only, on-device cash-flow health view.
// VMCashflowHealth does the arithmetic from transactions already decrypted on
// this device; this module only reads DataProvider.listTransactions(), renders
// allowlisted fields and listens for local change events. No writes, no
// network, no analytics and no console logging.

(function () {
  'use strict';

  const UNAVAILABLE = 'Cash-flow health is unavailable right now.';
  const SAFE_HREFS = new Set(['#budgetSection', '#transactionsSection']);
  const BAND_LABELS = Object.freeze({
    healthy: 'Healthy',
    thin: 'Thin',
    'spending above income': 'Spending above income',
    'no records': 'No records',
    steady: 'Steady',
    mixed: 'Mixed',
    variable: 'Variable'
  });

  // data-band uses the exact pure band string converted to safe kebab-case.
  // Mapping: 'spending above income' -> 'spending-above-income' and
  // 'no records' -> 'no-records'; 'healthy', 'thin', 'steady', 'mixed' and
  // 'variable' are unchanged. app.css selectors use these same values.
  const BAND_SLUGS = new Set([
    'healthy', 'thin', 'spending-above-income', 'no-records',
    'steady', 'mixed', 'variable'
  ]);
  const METRIC_IDS = [
    'cashflowHealthSavingsRate', 'cashflowHealthVolatility',
    'cashflowHealthAvgIncome', 'cashflowHealthAvgExpenses', 'cashflowHealthAvgNet'
  ];

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function text(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function number(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function money(value) {
    return window.VittiCurrency.formatINR(number(value));
  }

  // The pure module already reports rates as percentages rounded to one place,
  // and uses null when there is no recorded rate to show.
  function percent(value) {
    if (value === null || value === undefined || value === '') return '—';
    const parsed = Number(value);
    return Number.isFinite(parsed) ? String(parsed) + '%' : '—';
  }

  function bandSlug(value) {
    const slug = text(value).trim().replace(/\s+/g, '-');
    return BAND_SLUGS.has(slug) ? slug : '';
  }

  function bandLabel(value) {
    return BAND_LABELS[text(value).trim()] || 'Local estimate';
  }

  function pad(value) { return String(value).padStart(2, '0'); }

  // The pure module has no clock: the UI owns today's date and passes it in.
  function localIso(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  // Nudges are usually plain strings, but an object with an href is accepted
  // defensively: only the two documented in-page hashes may become a link.
  function nudgeText(nudge) {
    if (nudge === null || nudge === undefined) return '';
    if (typeof nudge === 'string') return nudge;
    if (typeof nudge !== 'object' || Array.isArray(nudge)) return '';
    if (nudge.text !== undefined) return text(nudge.text);
    if (nudge.message !== undefined) return text(nudge.message);
    return text(nudge.note);
  }

  function nudgeHtml(nudge) {
    const label = nudgeText(nudge);
    if (!label) return '';
    const href = nudge && typeof nudge === 'object' && !Array.isArray(nudge)
      ? text(nudge.href) : '';
    if (!SAFE_HREFS.has(href)) return escapeHtml(label);
    return '<a class="card-link cashflow-health-action" href="' + escapeHtml(href) + '">' +
      escapeHtml(label) + '</a>';
  }

  // The engine emits exactly three calendar buckets; buckets with no recorded
  // amount are placeholders, so they are never shown as real zero-value months.
  function recordedMonths(months) {
    return months.filter((month) => number(month.income) > 0 || number(month.expenses) > 0);
  }

  function monthsHtml(months, message) {
    const shown = recordedMonths(months);
    if (!shown.length) {
      return '<li class="empty-state">' + escapeHtml(message) + '</li>';
    }
    const peak = shown.reduce((largest, month) => (
      Math.max(largest, number(month.income), number(month.expenses))), 0);
    return shown.map((month) => {
      const income = number(month.income);
      const width = peak > 0 ? Math.max(2, Math.min(100, income / peak * 100)) : 0;
      return '<li class="cashflow-health-month">' +
        '<div class="cashflow-health-month-head">' +
        '<span class="cashflow-health-month-label">' + escapeHtml(month.label) + '</span>' +
        '<span class="cashflow-health-month-net">' + escapeHtml(money(month.net)) + '</span>' +
        '</div>' +
        '<div class="cashflow-health-bar" aria-hidden="true">' +
        '<span style="width:' + width.toFixed(1) + '%"></span></div>' +
        '<dl class="cashflow-health-month-values">' +
        '<div><dt>Income</dt><dd data-cashflow-amount="income">' +
        escapeHtml(money(month.income)) + '</dd></div>' +
        '<div><dt>Expenses</dt><dd data-cashflow-amount="expenses">' +
        escapeHtml(money(month.expenses)) + '</dd></div>' +
        '</dl></li>';
    }).join('');
  }

  function setChip(id, kind, band) {
    const chip = document.getElementById(id);
    if (!chip) return;
    const label = bandLabel(band);
    chip.setAttribute('data-band', bandSlug(band));
    chip.setAttribute('aria-label', kind + ' band: ' + label);
    chip.innerHTML = '<span class="cashflow-health-chip-band">' + escapeHtml(label) + '</span>';
  }

  function setValue(id, value) {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  }

  function render(result) {
    const message = text(result.message) || 'Based on records on this device';
    setValue('cashflowHealthStatus', message);
    setValue('cashflowHealthError', '');
    setValue('cashflowHealthSavingsRate', percent(result.savingsRate));
    setValue('cashflowHealthVolatility', percent(result.volatility));
    const sub = document.querySelector('.cashflow-health-subtitle');
    if (sub) {
      const n = Number(result.coverage) || 0;
      sub.textContent = n >= 3 ? 'Monthly averages · last three complete months'
        : 'Monthly averages · ' + n + ' recorded month' + (n === 1 ? '' : 's') + ' so far';
    }
    setValue('cashflowHealthAvgIncome', money(result.averages && result.averages.income));
    setValue('cashflowHealthAvgExpenses', money(result.averages && result.averages.expenses));
    setValue('cashflowHealthAvgNet', money(result.averages && result.averages.net));
    setChip('cashflowHealthSavingsBand', 'Savings', result.savingsBand);
    setChip('cashflowHealthVolatilityBand', 'Volatility', result.volatilityBand);

    const list = document.getElementById('cashflowHealthMonths');
    if (list) list.innerHTML = monthsHtml(result.months, message);
    const note = document.getElementById('cashflowHealthNote');
    if (note) note.innerHTML = nudgeHtml(result.nudge);
  }

  function renderUnavailable() {
    setValue('cashflowHealthStatus', 'Unavailable · local only');
    setValue('cashflowHealthError', UNAVAILABLE);
    METRIC_IDS.forEach((id) => setValue(id, '—'));
    ['cashflowHealthSavingsBand', 'cashflowHealthVolatilityBand'].forEach((id) => {
      const chip = document.getElementById(id);
      if (!chip) return;
      chip.setAttribute('data-band', '');
      chip.removeAttribute('aria-label');
      chip.textContent = '—';
    });
    const list = document.getElementById('cashflowHealthMonths');
    if (list) list.innerHTML = '';
    const note = document.getElementById('cashflowHealthNote');
    if (note) note.innerHTML = '';
  }

  async function refresh() {
    if (!document.getElementById('cashflowHealthMonths')) return;
    const sequence = ++refresh.seq;

    try {
      const engine = window.VMCashflowHealth;
      const currency = window.VittiCurrency;
      if (!engine || typeof engine.build !== 'function' ||
          !window.DataProvider || typeof window.DataProvider.listTransactions !== 'function' ||
          !currency || typeof currency.formatINR !== 'function') {
        renderUnavailable();
        return;
      }

      const transactions = await window.DataProvider.listTransactions();
      if (sequence !== refresh.seq) return;
      const source = Array.isArray(transactions) ? transactions : [];
      const result = engine.build({ transactions: source }, { today: localIso(new Date()) });
      if (sequence !== refresh.seq) return;
      if (!result || !Array.isArray(result.months) || !result.averages ||
          typeof result !== 'object') {
        throw new Error('Invalid cash-flow health result');
      }
      render(result);
    } catch (failure) {
      if (sequence === refresh.seq) renderUnavailable();
    } finally {
      if (sequence === refresh.seq) {
        document.dispatchEvent(new Event('vm:cashflow-health-refreshed'));
      }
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
    if (!document.getElementById('cashflowHealthMonths')) return;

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
