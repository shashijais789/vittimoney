// dashboard-insights.js — local spending analytics for the encrypted dashboard.
// Everything is derived from transactions already in DataProvider; the pure
// helpers are exposed as window.VMInsightMath for tests.

(function () {
  'use strict';

  const CATEGORIES = [
    { key: 'food', label: 'Food & dining', color: 'var(--chart-1)' },
    { key: 'transport', label: 'Transport', color: 'var(--chart-2)' },
    { key: 'shopping', label: 'Shopping', color: 'var(--chart-3)' },
    { key: 'bills', label: 'Bills & utilities', color: 'var(--chart-4)' },
    { key: 'health', label: 'Health', color: 'var(--chart-5)' },
    { key: 'entertainment', label: 'Entertainment', color: 'var(--chart-6)' },
    { key: 'other', label: 'Other', color: 'var(--chart-7)' }
  ];
  const META = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

  // One shared date boundary: a missing helper fails closed, never throws.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  function monthKey(date) {
    const d = date || new Date();
    if (typeof d === 'string') return d.slice(0, 7);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function shiftMonth(month, delta) {
    const parts = String(month || '').split('-');
    const year = Number(parts[0]);
    const monthNumber = Number(parts[1]);
    if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return monthKey();
    return monthKey(new Date(year, monthNumber - 1 + delta, 1));
  }

  function daysInMonth(month) {
    const parts = String(month || '').split('-');
    const year = Number(parts[0]);
    const monthNumber = Number(parts[1]);
    if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return 0;
    return new Date(year, monthNumber, 0).getDate();
  }

  function lastMonths(count, fromMonth) {
    const out = [];
    let current = fromMonth || monthKey();
    for (let i = 0; i < Math.max(0, count); i += 1) {
      out.unshift(current);
      current = shiftMonth(current, -1);
    }
    return out;
  }

  function spendByCategory(transactions, month) {
    const totals = {};
    const from = month + '-01';
    const to = month + '-' + String(daysInMonth(month)).padStart(2, '0');
    for (const txn of transactions || []) {
      if (!txn || txn.type !== 'expense' || !txn.date) continue;
      const date = calendarDay(txn.date);
      if (!date || date < from || date > to) continue;
      const amount = Number(txn.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const key = Object.prototype.hasOwnProperty.call(META, txn.category) ? txn.category : 'other';
      totals[key] = (totals[key] || 0) + amount;
    }
    return totals;
  }

  function totalSpend(transactions, month) {
    return Object.values(spendByCategory(transactions, month))
      .reduce((sum, value) => sum + value, 0);
  }

  function categoriesFrom(totals) {
    const entries = Object.entries(totals || {}).filter(([, amount]) => Number(amount) > 0);
    const total = entries.reduce((sum, [, amount]) => sum + amount, 0);
    return entries.map(([key, amount]) => {
      const meta = META[key] || { label: key.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), color: 'var(--chart-7)' };
      return {
        key,
        label: meta.label,
        color: meta.color,
        amount,
        pct: total > 0 ? Math.round((amount / total) * 100) : 0
      };
    }).sort((a, b) => b.amount - a.amount);
  }

  function dailyAverage(total, month, today) {
    const days = daysInMonth(month);
    if (!days) return 0;
    const current = monthKey(today);
    const usedDays = month === current && today instanceof Date
      ? Math.min(days, Math.max(1, today.getDate()))
      : days;
    return total / usedDays;
  }

  function changePct(current, previous) {
    if (!Number.isFinite(previous) || previous <= 0) return null;
    return Math.round(((current - previous) / previous) * 100);
  }

  function describe(transactions, month, count, today) {
    const totals = spendByCategory(transactions, month);
    const total = Object.values(totals).reduce((sum, value) => sum + value, 0);
    const previous = totalSpend(transactions, shiftMonth(month, -1));
    const trend = lastMonths(count || 6, month).map((key) => ({
      month: key,
      amount: totalSpend(transactions, key)
    }));
    const categories = categoriesFrom(totals);
    return {
      month,
      total,
      categories,
      topCategory: categories.length ? categories[0] : null,
      dailyAverage: dailyAverage(total, month, today),
      changePct: changePct(total, previous),
      trend
    };
  }

  window.VMInsightMath = {
    CATEGORIES, monthKey, shiftMonth, daysInMonth, lastMonths,
    spendByCategory, totalSpend, categoriesFrom, dailyAverage, changePct, describe
  };

  (async function init() {
    const ready = window.AppReady ? await window.AppReady : false;
    if (ready !== true || !document.getElementById('insightChart')) return;

    let month = monthKey();

    function $(id) { return document.getElementById(id); }
    function symbol() { return window.VittiCurrency ? window.VittiCurrency.symbol : '₹'; }
    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
      ));
    }
    function money(value) {
      if (window.VittiCurrency) return window.VittiCurrency.formatINR(value);
      const n = Number(value) || 0;
      const abs = Math.abs(n);
      const [whole, decimals] = abs.toFixed(2).split('.');
      const last3 = whole.slice(-3);
      const rest = whole.slice(0, -3);
      const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
      return (n < 0 ? '−' : '') + symbol() + grouped + '.' + decimals;
    }
    function shortMoney(value) {
      const n = Number(value) || 0;
      if (n >= 10000000) return (n / 10000000).toFixed(1) + ' Cr';
      if (n >= 100000) return (n / 100000).toFixed(1) + ' L';
      if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
      return String(Math.round(n));
    }

    function donut(categories, total) {
      if (!categories.length) {
        return '<circle cx="90" cy="90" r="64" fill="none" stroke="var(--border)" stroke-width="22"/>';
      }
      const circumference = 2 * Math.PI * 64;
      let offset = 0;
      return categories.map((cat) => {
        const length = total > 0 ? (cat.amount / total) * circumference : 0;
        const segment = `<circle cx="90" cy="90" r="64" fill="none" stroke="${cat.color}" stroke-width="22" stroke-dasharray="${length.toFixed(2)} ${(circumference - length).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 90 90)"/>`;
        offset += length;
        return segment;
      }).join('');
    }

    function trendBars(trend) {
      const peak = Math.max(1, ...trend.map((point) => point.amount));
      return trend.map((point) => {
        const height = Math.max(2, Math.round((point.amount / peak) * 82));
        const parts = point.month.split('-');
        const label = new Date(Number(parts[0]), Number(parts[1]) - 1, 1)
          .toLocaleDateString('en-IN', { month: 'short' });
        return `<div class="trend-col" title="${escapeHtml(point.month)}: ${escapeHtml(money(point.amount))}">
          <div class="trend-bar-track"><i class="trend-bar ${point.month === month ? 'current' : ''}" style="height:${height}px"></i></div>
          <span class="trend-label">${escapeHtml(label)}</span>
        </div>`;
      }).join('');
    }

    async function refresh() {
      const transactions = await DataProvider.listTransactions();
      const info = describe(transactions, month, 6, new Date());

      $('insightMonthLabel').textContent = new Date(Number(month.split('-')[0]), Number(month.split('-')[1]) - 1, 1)
        .toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
      $('insightTotal').textContent = money(info.total);
      $('insightTop').textContent = info.topCategory ? info.topCategory.label : '—';
      $('insightDaily').textContent = money(info.dailyAverage) + '/day';
      const change = $('insightChange');
      if (info.changePct === null) {
        change.textContent = 'No prior month';
        change.className = 'dash-mini-val';
      } else {
        const rising = info.changePct > 0;
        // The current month is still running: say the comparison is partial
        // (this month so far vs the whole of last month).
        const now = new Date();
        const thisMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
        const partial = month === thisMonth;
        change.textContent = (rising ? '+' : '') + info.changePct + '% vs last month' + (partial ? ' (so far)' : '');
        change.title = partial ? 'This month so far compared with the whole of last month.' : '';
        change.className = 'dash-mini-val ' + (rising ? 'negative' : 'positive');
      }

      const chart = $('insightChart');
      chart.setAttribute('aria-label', info.categories.length
        ? 'Spending by category: ' + info.categories.map((c) => c.label + ' ' + c.pct + ' percent').join(', ')
        : 'No spending recorded for this month');
      chart.innerHTML = donut(info.categories, info.total) +
        '<circle cx="90" cy="90" r="42" fill="var(--panel)"/>';
      $('insightChartCenter').innerHTML = '<strong>' + escapeHtml(shortMoney(info.total)) + '</strong><small>total</small>';

      const legend = $('insightLegend');
      if (!info.categories.length) {
        legend.innerHTML = '<p class="empty-state">No expenses recorded for this month.</p>';
      } else {
        legend.innerHTML = info.categories.map((cat) => `<div class="legend-row">
          <span class="legend-dot" style="background:${cat.color}" aria-hidden="true"></span>
          <span class="legend-label">${escapeHtml(cat.label)}</span>
          <span class="legend-amount">${escapeHtml(money(cat.amount))}</span>
          <span class="legend-pct">${cat.pct}%</span>
        </div>`).join('');
      }
      const trendEl = $('insightTrend');
      trendEl.setAttribute('aria-label', 'Monthly spending: ' + info.trend
        .map((point) => point.month + ' ' + money(point.amount)).join(', '));
      trendEl.innerHTML = trendBars(info.trend);
    }

    $('insightPrev').addEventListener('click', () => { month = shiftMonth(month, -1); refresh(); });
    $('insightNext').addEventListener('click', () => { month = shiftMonth(month, 1); refresh(); });
    $('insightToday').addEventListener('click', () => { month = monthKey(); refresh(); });
    document.addEventListener('vm:transactions-changed', refresh);
    if (window.VittiCurrency) window.VittiCurrency.onChange(refresh);
    await refresh();
  })();
})();
