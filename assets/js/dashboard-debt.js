// dashboard-debt.js — on-device debt payoff scenarios for the encrypted dashboard.
// Reads saved loans through DataProvider only; no estimates, errors or notes are
// uploaded, and this module never writes to storage.

(function () {
  'use strict';

  const TITLES = Object.freeze({ baseline: 'Baseline', avalanche: 'Avalanche', snowball: 'Snowball' });
  const DASH = '—';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function formatMoney(value) {
    const number = Number(value);
    const safe = Number.isFinite(number) ? number : 0;
    if (window.VittiCurrency && typeof window.VittiCurrency.formatINR === 'function') {
      return window.VittiCurrency.formatINR(safe);
    }
    return '₹' + safe.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  function extraMonthlyValue(input) {
    const number = Number(input && input.value);
    return Number.isFinite(number) ? Math.max(0, number) : 0;
  }

  function monthKey(date) {
    if (window.VMBudgetMath && typeof window.VMBudgetMath.monthKey === 'function') {
      return window.VMBudgetMath.monthKey(date);
    }
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  }

  function sumBalances(balances) {
    if (balances == null) return 0;
    const values = Array.isArray(balances)
      ? balances
      : (typeof balances === 'object' ? Object.values(balances) : [balances]);
    return values.reduce((sum, value) => {
      const number = Number(value);
      return sum + (Number.isFinite(number) ? number : 0);
    }, 0);
  }

  function metric(key, label, value) {
    return '<li class="debt-metric" role="listitem" data-metric="' + key + '">' +
      '<span class="debt-metric-label">' + escapeHtml(label) + '</span>' +
      '<span class="debt-metric-value">' + escapeHtml(value) + '</span>' +
      '</li>';
  }

  function renderScenario(key, result, bestStrategy) {
    const row = result || {};
    const months = Number(row.months);
    const savedMonths = Number(row.monthsSaved);
    const badge = bestStrategy === key
      ? '<span class="debt-badge">Recommended</span>'
      : (bestStrategy === null && key === 'baseline'
        ? '<span class="debt-badge">Current plan</span>' : '');
    return '<article class="debt-scenario" data-strategy="' + key + '" ' +
      'aria-label="' + escapeHtml(TITLES[key] + ' payoff scenario') + '">' +
      '<h3 class="debt-scenario-title">' + escapeHtml(TITLES[key]) + badge + '</h3>' +
      '<ul class="debt-metrics" role="list">' +
        metric('months', 'Months', Number.isFinite(months) ? String(Math.round(months)) : DASH) +
        metric('payoffMonth', 'Payoff month', row.feasible === false ||
          row.payoffMonth == null || row.payoffMonth === '' ? DASH : String(row.payoffMonth)) +
        metric('totalInterest', 'Total interest', formatMoney(row.totalInterest)) +
        metric('interestSaved', 'Interest saved', formatMoney(row.interestSaved)) +
        metric('monthsSaved', 'Months saved', Number.isFinite(savedMonths)
          ? String(Math.round(savedMonths)) + ' mo' : DASH) +
      '</ul></article>';
  }

  function renderWarnings(warnings) {
    const list = Array.isArray(warnings) ? warnings.filter((item) => {
      const text = item && typeof item === 'object'
        ? (item.message || item.text || item.detail || '') : item;
      return text != null && String(text) !== '';
    }) : [];
    if (!list.length) return '';
    return '<ul class="debt-warnings" aria-label="Payoff plan notes">' +
      list.map((item) => {
        const text = item && typeof item === 'object'
          ? (item.message || item.text || item.detail || '') : item;
        return '<li>' + escapeHtml(text) + '</li>';
      }).join('') + '</ul>';
  }

  function renderOrder(detail, title, normalizedLoans) {
    const order = Array.isArray(detail && detail.order) ? detail.order : [];
    if (!order.length) return '';
    const names = new Map();
    (Array.isArray(normalizedLoans) ? normalizedLoans : []).forEach((loan) => {
      if (loan && loan.id != null) {
        names.set(String(loan.id), loan.name == null || loan.name === '' ? String(loan.id) : loan.name);
      }
    });
    return '<div class="debt-recommendation">' +
      '<p class="dash-card-sub">Payoff order · ' + escapeHtml(title) + '</p>' +
      '<ol class="debt-order" aria-label="Loan payoff order">' +
      order.map((id) => '<li>' + escapeHtml(names.get(String(id)) || id) + '</li>').join('') +
      '</ol></div>';
  }

  function renderSchedule(detail, title) {
    const schedule = Array.isArray(detail && detail.schedule)
      ? detail.schedule.slice(0, 6) : [];
    if (!schedule.length) return '';
    const rows = schedule.map((row) => {
      const entry = row || {};
      const label = entry.monthLabel == null || entry.monthLabel === ''
        ? (entry.month == null ? DASH : entry.month) : entry.monthLabel;
      return '<tr>' +
        '<th scope="row">' + escapeHtml(label) + '</th>' +
        '<td class="num">' + escapeHtml(formatMoney(entry.payment)) + '</td>' +
        '<td class="num">' + escapeHtml(formatMoney(entry.interest)) + '</td>' +
        '<td class="num">' + escapeHtml(formatMoney(sumBalances(entry.balances))) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="debt-schedule-wrap" tabindex="0" role="region" aria-label="' +
      escapeHtml(title) + ' payoff schedule, scrollable">' +
      '<table class="debt-schedule" aria-label="First six months of the ' + escapeHtml(title) + ' plan">' +
      '<caption class="dash-card-sub">First six months of the ' + escapeHtml(title) + ' plan</caption>' +
      '<thead><tr><th scope="col">Month</th><th scope="col">Payment</th>' +
      '<th scope="col">Interest</th><th scope="col">Balance</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>';
  }

  async function refresh() {
    const results = document.getElementById('debtPlanResults');
    if (!results) return;
    const summary = document.getElementById('debtPlanSummary');
    const error = document.getElementById('debtPlanError');
    const input = document.getElementById('debtExtraPayment');
    const button = document.getElementById('debtCompareBtn');
    if (button) button.disabled = true;

    try {
      const stored = await window.DataProvider.listLoans();
      const loans = (Array.isArray(stored) ? stored : []).filter((loan) => {
        if (!loan || !Object.prototype.hasOwnProperty.call(loan, 'principal')) return false;
        const principal = Number(loan.principal);
        if (!Number.isFinite(principal) || principal <= 0) return false;
        return loan.kind === 'loan' || Object.prototype.hasOwnProperty.call(loan, 'principal');
      });

      if (error) error.textContent = '';
      if (!loans.length) {
        results.innerHTML = '<p class="empty-state">No loans yet. ' +
          '<a href="#loansSection">Add a loan</a> to compare payoff plans.</p>';
        if (summary) summary.textContent = 'Nothing to compare yet · local only';
        return;
      }

      const result = await window.VMDebtPlanner.compare(loans, {
        extraMonthly: extraMonthlyValue(input),
        startMonth: monthKey(new Date())
      });
      const scenarios = result && result.loans ? result.loans : loans;
      const bestValue = result && result.best ? result.best.strategy : null;
      const best = bestValue === 'avalanche' || bestValue === 'snowball' ? bestValue : null;
      const detailKey = best || 'baseline';
      const detail = result && result[detailKey];
      const compared = Array.isArray(scenarios) ? scenarios.length : loans.length;

      let html = '<div class="debt-scenarios">' +
        ['baseline', 'avalanche', 'snowball'].map((key) =>
          renderScenario(key, result && result[key], best)).join('') + '</div>';
      html += renderWarnings(result && result.warnings);
      html += renderOrder(detail, TITLES[detailKey], scenarios);
      html += renderSchedule(detail, TITLES[detailKey]);
      results.innerHTML = html;

      if (summary) {
        const baselineUnfinished = result && result.baseline && result.baseline.feasible === false;
        const savedInterest = best ? Number(result.best.interestSaved) : 0;
        const savedMonths = best ? Number(result.best.monthsSaved) : 0;
        const loanLabel = compared === 1 ? 'loan' : 'loans';
        if (baselineUnfinished) {
          summary.textContent = 'Compared ' + compared + ' ' + loanLabel +
            ' · baseline does not clear at current EMIs · savings not comparable · local only';
        } else if (best && (savedInterest > 0 || savedMonths > 0)) {
          summary.textContent = 'Compared ' + compared + ' ' + loanLabel + ' · best: ' + TITLES[best] +
            ' · saves ' + formatMoney(savedInterest) + ' and ' + savedMonths + ' months · local only';
        } else if (compared === 1) {
          // Avalanche and snowball only differ in which loan gets extra money
          // first; with one loan all three plans are the same by definition.
          summary.textContent = 'Compared 1 loan · with one loan all three strategies match; add an extra monthly payment to see its effect · local only';
        } else {
          summary.textContent = 'Compared ' + compared + ' ' + loanLabel + ' · local only';
        }
      }
    } catch (failure) {
      if (error) {
        error.textContent = 'Payoff plans could not be calculated from your saved loans.';
      }
      if (summary) summary.textContent = 'Unavailable · local only';
      results.innerHTML = '';
    } finally {
      if (button) button.disabled = false;
      document.dispatchEvent(new Event('vm:debts-refreshed'));
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !document.getElementById('debtPlanResults')) return;

    document.addEventListener('vm:records-changed', refresh);
    const button = document.getElementById('debtCompareBtn');
    if (button) button.addEventListener('click', refresh);
    const input = document.getElementById('debtExtraPayment');
    if (input) {
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        refresh();
      });
    }
    if (window.VittiCurrency && typeof window.VittiCurrency.onChange === 'function') {
      window.VittiCurrency.onChange(refresh);
    }
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
