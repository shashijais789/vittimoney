// dashboard-cashflow.js — on-device 90-day outlook and weekly briefing.
// Reads only records already present in the unlocked encrypted store. Every
// number is explainable and nothing is sent anywhere.
//
// This module is deliberately independent of dashboard.js so it can fail soft:
// if no cash-flow inputs exist, it renders an honest empty state instead of
// inventing a forecast.
(function () {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function money(value, digits) {
    if (window.VittiCurrency && typeof window.VittiCurrency.format === 'function') {
      return window.VittiCurrency.format(value, { digits: digits == null ? 0 : digits });
    }
    const number = Number(value) || 0;
    return '₹' + Math.round(number).toLocaleString('en-IN');
  }

  function isoDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return year + '-' + month + '-' + day;
  }

  function monthKey(date) {
    return isoDate(date).slice(0, 7);
  }

  function cashBalance(accounts) {
    let total = 0;
    let found = false;
    for (const account of accounts || []) {
      const type = String(account && account.type || '').toLowerCase();
      if (type === 'loan' || type === 'credit') continue;
      const balance = Number(account && account.balance);
      if (!Number.isFinite(balance) || balance <= 0) continue;
      total += balance;
      found = true;
    }
    if (found) return Math.round(total * 100) / 100;
    return window.VMOverviewMath ? window.VMOverviewMath.netWorth(accounts).assets : 0;
  }

  function goalInputs(goals) {
    if (!window.VMRecordsMath) return [];
    return (goals || []).map((goal) => {
      const metrics = window.VMRecordsMath.goalMetrics(goal);
      return {
        name: goal.name || 'Goal',
        monthly: metrics.planned,
        monthsRemaining: metrics.months,
        remaining: metrics.remaining
      };
    });
  }

  function sparkline(series) {
    if (!series.length) return '';
    const width = 600;
    const height = 140;
    const padding = 8;
    const values = series.map((point) => point.balance);
    const min = Math.min.apply(null, values.concat([0]));
    const max = Math.max.apply(null, values.concat([0]));
    const span = max - min || 1;
    const step = Math.max(1, Math.ceil(series.length / 30));
    const points = series.filter((point, index) => index % step === 0 || index === series.length - 1);
    const coords = points.map((point, index) => {
      const x = points.length === 1 ? width / 2 : padding + (index / (points.length - 1)) * (width - padding * 2);
      const y = height - padding - ((point.balance - min) / span) * (height - padding * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    });
    const zeroY = height - padding - ((0 - min) / span) * (height - padding * 2);
    return '<svg class="spark" viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" role="img" aria-label="Projected balance over the next 90 days">' +
      '<line x1="' + padding + '" y1="' + zeroY.toFixed(1) + '" x2="' + (width - padding) + '" y2="' + zeroY.toFixed(1) + '" stroke="var(--border-strong)" stroke-dasharray="4 4" stroke-width="1"/>' +
      '<polyline points="' + coords.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>' +
      '</svg>';
  }

  function renderEmpty(host, message) {
    host.innerHTML = '<p class="empty-state">' + escapeHtml(message) + '</p>';
  }

  async function init() {
    const ready = window.AppReady ? await window.AppReady : false;
    const section = document.getElementById('outlookSection');
    if (ready !== true || !section || !window.VMCashflow) return;

    const $ = (id) => document.getElementById(id);
    const [transactions, accounts, loans, goals] = await Promise.all([
      DataProvider.listTransactions(),
      DataProvider.listAccounts(),
      DataProvider.listLoans(),
      DataProvider.listGoals()
    ]);

    const today = new Date();
    const todayIso = isoDate(today);
    if (!window.VMCashflow.hasProjectionInputs(transactions, { today: todayIso, months: 3 })) {
      $('outlookUpdated').textContent = 'Updated ' + today.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      $('forecastRunway').textContent = '90-day outlook';
      $('outlookSafe').textContent = '—';
      $('outlookEnd').textContent = '—';
      const low = $('outlookLow');
      low.textContent = '—';
      low.classList.remove('negative');
      $('forecastSpark').innerHTML = '';
      $('forecastAssumptions').textContent = 'Add at least one income and one expense record to see a 90-day projection.';
      const thisWeekSafe = $('thisWeekSafe');
      const thisWeekRecurring = $('thisWeekRecurring');
      const thisWeekNote = $('thisWeekNote');
      if (thisWeekSafe) thisWeekSafe.textContent = '—';
      if (thisWeekRecurring) thisWeekRecurring.textContent = '—';
      if (thisWeekNote) thisWeekNote.textContent = 'Add income and expense records to see this week. The 90-day detail stays below.';
      const thisWeekUpdated = $('thisWeekUpdated');
      if (thisWeekUpdated) thisWeekUpdated.textContent = 'Updated ' + today.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      renderEmpty($('briefingCards'), 'Add transactions or goals to get a weekly briefing.');
      renderEmpty($('recurringList'), 'No recurring payments detected yet. Import a few months of statements to see subscriptions and bills here.');
      return;
    }
    const recurring = window.VMCashflow.detectRecurring(transactions);
    const averageDaily = window.VMCashflow.averageDailyVariable(transactions, {
      today: todayIso, months: 3, recurring
    });
    const income = window.VMCashflow.monthlyIncome(transactions, { today: todayIso, months: 3 });
    const opening = cashBalance(accounts);
    const forecast = window.VMCashflow.forecast({
      from: todayIso,
      days: 90,
      openingBalance: opening,
      monthlyIncome: income.monthly,
      incomeDay: income.incomeDay,
      loans: loans,
      recurring: recurring,
      averageDailyVariable: averageDaily
    });

    const currentMonth = monthKey(today);
    const insight = window.VMInsightMath && typeof window.VMInsightMath.describe === 'function'
      ? window.VMInsightMath.describe(transactions, currentMonth, 6, today)
      : { total: 0, topCategory: null };
    const briefing = window.VMCashflow.briefing({
      income: insight.total > 0 ? income.monthly : 0,
      expenses: insight.total,
      recurring: recurring,
      topCategory: insight.topCategory,
      forecast: forecast,
      goals: goalInputs(goals)
    });

    $('outlookUpdated').textContent = 'Updated ' + today.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    $('forecastRunway').textContent = '90-day projection';
    // One figure for "safe to spend": the weekly share of this pay cycle's
    // spare money after card dues and planned goal contributions, capped by
    // what is left in this month's budget.
    const cardDues = (accounts || []).reduce((sum, a) => (
      String(a && a.type || '').toLowerCase() === 'credit' && Number(a.balance) < 0 ? sum + Math.abs(Number(a.balance)) : sum
    ), 0);
    const goalReserve = (goals || []).reduce((sum, g) => (
      g && g.kind !== 'fire' ? sum + Math.max(0, Number(g.monthlyContribution) || 0) : sum
    ), 0);
    let budgetRemaining = null;
    try {
      const budget = await DataProvider.getBudget(currentMonth);
      const limits = budget && budget.limits ? Object.values(budget.limits).map(Number).filter(Number.isFinite) : [];
      if (limits.length) {
        const planned = limits.reduce((a, b) => a + b, 0);
        const spent = (transactions || []).reduce((sum, t) => (
          t && t.type === 'expense' && typeof t.date === 'string' && t.date.slice(0, 7) === currentMonth ? sum + (Number(t.amount) || 0) : sum
        ), 0);
        budgetRemaining = planned - spent;
      }
    } catch (e) { budgetRemaining = null; }
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const safe = window.VMCashflow.weeklySafeToSpend({
      forecast,
      cardDues,
      goalReserve,
      budgetRemaining,
      daysLeftInMonth: monthEnd - today.getDate() + 1,
      monthlySurplus: income.monthly
        - window.VMCashflow.loanOutflows(loans).reduce((sum, l) => sum + l.amount, 0)
        - recurring.reduce((sum, item) => sum + (Number(item.annual) || 0), 0) / 12
        - goalReserve
    });
    $('outlookSafe').textContent = money(safe.amount);
    $('outlookEnd').textContent = money(forecast.endingBalance);
    $('outlookLow').textContent = forecast.firstLowBalance
      ? new Date(forecast.firstLowBalance + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
      : 'None projected';
    $('outlookLow').classList.toggle('negative', !!forecast.firstLowBalance);
    $('forecastSpark').innerHTML = sparkline(forecast.series);
    $('forecastAssumptions').textContent =
      'Assumes ' + money(income.monthly) + '/month income, ' + money(averageDaily, 2) +
      '/day average variable spend, ' + loans.length + ' loan EMI' + (loans.length === 1 ? '' : 's') +
      ' and ' + recurring.length + ' detected recurring series. Opening cash: ' + money(opening) + '.';

    // W5: promote the same safe-to-spend figure to the top of Money. It is a
    // read of the outlook above, not a second calculation.
    const thisWeekSafe = $('thisWeekSafe');
    const thisWeekRecurring = $('thisWeekRecurring');
    if (thisWeekSafe) thisWeekSafe.textContent = money(safe.amount);
    if (thisWeekRecurring) {
      const monthlyRecurring = recurring.reduce((sum, item) => sum + (Number(item.annual) || 0), 0) / 12;
      thisWeekRecurring.textContent = recurring.length
        ? money(monthlyRecurring) + '/mo'
        : 'None detected';
    }
    const thisWeekNote = $('thisWeekNote');
    if (thisWeekNote) {
      const basis = safe.basis === 'budget'
        ? 'Your share of what is left in this month\'s budget.'
        : safe.basis === 'surplus'
        ? 'A week\'s share of what your month leaves after bills, EMIs and goal savings.'
        : 'Spare cash after bills, EMIs, card dues' + (goalReserve > 0 ? ', goal savings' : '') + ' and your usual spending' +
          (safe.payday ? ', until pay day on ' + new Date(safe.payday + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '') + '.';
      thisWeekNote.textContent = basis;
    }
    const thisWeekUpdated = $('thisWeekUpdated');
    if (thisWeekUpdated) thisWeekUpdated.textContent = 'Updated ' + today.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

    const briefHost = $('briefingCards');
    if (!briefing.cards.length) {
      renderEmpty(briefHost, 'Add transactions or goals to get a weekly briefing.');
    } else {
      briefHost.innerHTML = briefing.cards.map((card) => (
        '<div class="brief-item">' +
          '<span class="brief-dot ' + escapeHtml(card.tone) + '" aria-hidden="true"></span>' +
          '<div><strong>' + escapeHtml(card.title) + '</strong>' +
          '<p class="dash-card-sub">' + escapeHtml(card.detail) + '</p></div>' +
        '</div>'
      )).join('');
    }
    const list = $('recurringList');
    if (!recurring.length) {
      renderEmpty(list, 'No recurring payments detected yet. Import a few months of statements to see subscriptions and bills here.');
    } else {
      list.innerHTML = '<ul class="recurring-rows">' + recurring.slice(0, 8).map((item) => (
        '<li><span>' + escapeHtml(categoryName(item.category)) + (item.note ? ' · ' + escapeHtml(sentenceCase(item.note)) : '') + '</span>' +
        '<span>' + money(item.amount) + ' / ' + escapeHtml(item.cadence) + '</span></li>'
      )).join('') + '</ul>';
    }
  }

  function categoryName(key) {
    const list = window.VMCategoryRules && window.VMCategoryRules.CATEGORIES;
    const found = Array.isArray(list) ? list.find((entry) => entry.key === key) : null;
    if (found) return found.label;
    return sentenceCase(String(key || 'Other').replace(/[-_]/g, ' '));
  }

  function sentenceCase(text) {
    const value = String(text || '');
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
