// alerts.js — local-only, deterministic alerts derived from records the user already has.
// Helpers are injected as window.*; this module never touches DOM, storage, network or timers.
// Callers pass `today` so a replay of the same input produces the same output.

(function () {
  'use strict';

  const DAY_MS = 86400000;
  const TYPE_PRIORITY = { budget: 0, cashflow: 1, spike: 2, goal: 3 };
  const SEVERITY_PRIORITY = { critical: 0, warn: 1 };
  const REQUIRED = {
    VMBudgetMath: ['monthKey', 'categorySpend', 'budgetSummary'],
    VMCashflow: ['parseDate', 'iso', 'detectRecurring', 'averageDailyVariable', 'monthlyIncome', 'forecast'],
    VMInsightMath: ['spendByCategory', 'shiftMonth'],
    VMRecordsMath: ['goalMetrics']
  };

  function defaultMoney(value) {
    const number = Number(value);
    return '₹' + Math.round(Number.isFinite(number) ? number : 0).toLocaleString('en-IN');
  }

  // Median is robust to one unusually large historic month, unlike a mean.
  function median(values) {
    const sorted = (Array.isArray(values) ? values : [])
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
    if (!sorted.length) return 0;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  // Invalid or hostile thresholds fall back rather than silently skewing advice.
  function optionNumber(options, key, fallback, min, max, integer) {
    const raw = options ? options[key] : undefined;
    if (raw === null || raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value)) return fallback;
    const clamped = Math.min(max, Math.max(min, value));
    return integer ? Math.round(clamped) : clamped;
  }

  function helpers() {
    const scope = typeof window !== 'undefined' ? window : null;
    const found = {};
    for (const name of Object.keys(REQUIRED)) {
      const helper = scope && scope[name];
      for (const method of REQUIRED[name]) {
        if (!helper || typeof helper[method] !== 'function') {
          throw new Error('VMAlerts.collect requires window.' + name + '.' + method + '.');
        }
      }
      found[name] = helper;
    }
    const insight = found.VMInsightMath;
    const hasCategories = Array.isArray(insight.CATEGORIES) && insight.CATEGORIES.length > 0;
    if (typeof insight.categoriesFrom !== 'function' && !hasCategories) {
      throw new Error('VMAlerts.collect requires window.VMInsightMath.CATEGORIES or categoriesFrom for labels.');
    }
    return found;
  }

  function cashBalance(accounts) {
    let total = 0;
    let found = false;
    for (const account of Array.isArray(accounts) ? accounts : []) {
      const type = String((account && account.type) || '').toLowerCase();
      if (type === 'loan' || type === 'credit') continue;
      const balance = Number(account && account.balance);
      if (!Number.isFinite(balance) || balance <= 0) continue;
      total += balance;
      found = true;
    }
    if (found) return Math.round(total * 100) / 100;
    const scope = typeof window !== 'undefined' ? window : null;
    if (scope && scope.VMOverviewMath && typeof scope.VMOverviewMath.netWorth === 'function') {
      const worth = scope.VMOverviewMath.netWorth(accounts) || {};
      const assets = Number(worth.assets);
      if (Number.isFinite(assets)) return Math.round(assets * 100) / 100;
    }
    return 0;
  }

  function todayParts(cashflow, value) {
    if (!value) throw new Error('VMAlerts.collect requires input.today as a YYYY-MM-DD string or Date.');
    const ms = cashflow.parseDate(value);
    if (ms === null) throw new Error('VMAlerts.collect requires a valid input.today (YYYY-MM-DD or Date).');
    const iso = cashflow.iso(ms);
    // A local-midnight Date keeps goal month arithmetic aligned with the ISO day.
    return { iso, ms, date: value instanceof Date ? value : new Date(iso + 'T00:00:00') };
  }

  function budgetAlerts(budgetMath, transactions, budget, month, budgetPct, formatMoney) {
    const summary = budgetMath.budgetSummary(budget, budgetMath.categorySpend(transactions, month));
    const alerts = [];
    for (const row of summary.rows || []) {
      const limit = Number(row.limit) || 0;
      const actual = Number(row.actual) || 0;
      const pct = Number(row.pct) || 0;
      if (!(limit > 0) || !(pct >= budgetPct)) continue;
      const critical = pct > 100;
      const label = String(row.label || row.key);
      alerts.push({
        id: 'budget:' + row.key,
        type: 'budget',
        severity: critical ? 'critical' : 'warn',
        title: label + (critical ? ' over budget' : ' nearing budget limit'),
        detail: label + ' is at ' + formatMoney(actual) + ' of ' + formatMoney(limit) + ' (' + pct + '%).',
        href: '#budgetSection',
        actionLabel: 'Review budget',
        metrics: { limit, actual, remaining: Number(row.remaining) || 0, pct, state: row.state }
      });
    }
    return alerts;
  }

  function cashflowAlerts(cashflow, transactions, accounts, loans, today, forecastDays, lowBalanceDays) {
    const recurring = cashflow.detectRecurring(transactions);
    const averageDailyVariable = cashflow.averageDailyVariable(transactions, {
      today: today.iso, months: 3, recurring
    });
    const income = cashflow.monthlyIncome(transactions, { today: today.iso, months: 3 });
    const openingBalance = cashBalance(accounts);
    const forecast = cashflow.forecast({
      from: today.iso,
      days: forecastDays,
      openingBalance,
      monthlyIncome: income.monthly,
      incomeDay: income.incomeDay,
      loans,
      recurring,
      averageDailyVariable
    });
    if (!forecast || !forecast.firstLowBalance) return [];
    const lowMs = cashflow.parseDate(forecast.firstLowBalance);
    if (lowMs === null) return [];
    const daysAway = Math.max(0, Math.round((lowMs - today.ms) / DAY_MS));
    const when = daysAway === 0 ? 'today' : (daysAway === 1 ? 'in 1 day' : 'in ' + daysAway + ' days');
    return [{
      id: 'cashflow:low-balance',
      type: 'cashflow',
      severity: daysAway <= lowBalanceDays ? 'critical' : 'warn',
      title: 'Low balance projected',
      detail: 'Balance may fall below zero on ' + forecast.firstLowBalance + ' (' + when + ').',
      href: '#outlookSection',
      actionLabel: 'Review outlook',
      metrics: {
        date: forecast.firstLowBalance,
        daysAway,
        openingBalance,
        endingBalance: Number(forecast.endingBalance) || 0,
        safeToSpend: Number(forecast.safeToSpend) || 0
      }
    }];
  }

  function spikeAlerts(insight, transactions, month, lookbackMonths, spikeRatio, minSpikeAmount, formatMoney) {
    const current = insight.spendByCategory(transactions, month);
    const labels = {};
    if (Array.isArray(insight.CATEGORIES)) {
      for (const category of insight.CATEGORIES) {
        if (category && category.key) labels[category.key] = category.label;
      }
    }
    if (typeof insight.categoriesFrom === 'function') {
      for (const category of insight.categoriesFrom(current)) labels[category.key] = category.label;
    }
    const previous = [];
    for (let i = 1; i <= lookbackMonths; i += 1) {
      previous.push(insight.spendByCategory(transactions, insight.shiftMonth(month, -i)));
    }

    const candidates = [];
    for (const key of Object.keys(current)) {
      const now = Number(current[key]);
      if (!Number.isFinite(now) || now <= 0) continue;
      // Zero-spend months stay in the window: a median over three complete
      // months is robust to one outlier month and avoids claiming a spike when
      // there is not enough history to establish a typical level.
      const monthly = previous.map(function (totals) {
        return Math.max(0, Number(totals && totals[key]) || 0);
      });
      const typical = median(monthly);
      if (!(typical > 0)) continue;
      const ratio = now / typical;
      const delta = now - typical;
      if (!(ratio > spikeRatio) || !(delta >= minSpikeAmount)) continue;
      candidates.push({ key, label: String(labels[key] || key), current: now, median: typical, ratio, delta });
    }
    candidates.sort((a, b) => (
      b.delta - a.delta || (a.key < b.key ? -1 : (a.key > b.key ? 1 : 0))
    ));
    // More than three shocks overwhelms an action list; keep the largest deltas.
    return candidates.slice(0, 3).map((candidate) => {
      const months = lookbackMonths === 1 ? 'month' : 'months';
      return {
        id: 'spike:' + candidate.key,
        type: 'spike',
        severity: 'warn',
        title: candidate.label + ' spending spike',
        detail: candidate.label + ' spend is ' + formatMoney(candidate.current) +
          ' so far this month vs a median ' + formatMoney(candidate.median) +
          ' over the last ' + lookbackMonths + ' complete ' + months +
          ' (' + Math.round((candidate.ratio - 1) * 100) + '% above the median).',
        href: '#spendingSection',
        actionLabel: 'Review spending',
        metrics: {
          category: candidate.key,
          label: candidate.label,
          current: candidate.current,
          median: candidate.median,
          ratio: candidate.ratio,
          delta: candidate.delta
        }
      };
    });
  }

  function goalAlerts(records, goals, today, cashflow, formatMoney) {
    const alerts = [];
    for (const goal of goals || []) {
      if (!goal || goal.kind === 'fire') continue;
      const metrics = records.goalMetrics(goal, today.date);
      if (!(metrics.remaining > 0)) continue;
      const name = String(goal.name || 'Goal');
      const targetIso = goal.targetDate ? String(goal.targetDate).slice(0, 10) : '';
      const targetMs = targetIso ? cashflow.parseDate(targetIso) : null;
      const passed = targetMs !== null && targetMs < today.ms;
      const daysLeft = targetMs === null ? null : Math.round((targetMs - today.ms) / DAY_MS);
      const shared = {
        type: 'goal',
        href: '#goalsSection',
        actionLabel: 'Review goals',
        metrics: {
          months: metrics.months,
          daysLeft,
          remaining: metrics.remaining,
          needed: metrics.needed,
          planned: metrics.planned,
          pct: metrics.pct
        }
      };
      const id = 'goal:' + (goal.id || name);
      if (passed) {
        alerts.push(Object.assign({}, shared, {
          id,
          severity: 'critical',
          title: name + ' target date passed',
          detail: name + ' still has ' + formatMoney(metrics.remaining) + ' left after its target date.'
        }));
      } else if (metrics.needed !== null && metrics.planned < metrics.needed) {
        alerts.push(Object.assign({}, shared, {
          id,
          severity: 'warn',
          title: name + ' is off pace',
          detail: name + ' needs ' + formatMoney(metrics.needed) + '/month (before any investment growth) but the plan is ' +
            formatMoney(metrics.planned) + '/month.'
        }));
      } else if (daysLeft !== null && daysLeft >= 0 && daysLeft <= 30 &&
                 metrics.planned < metrics.remaining) {
        // Whole-month rounding collapses near-term goals to zero months; be
        // useful without claiming a future date has already passed.
        alerts.push(Object.assign({}, shared, {
          id,
          severity: 'warn',
          title: name + ' target date is close',
          detail: name + ' still has ' + formatMoney(metrics.remaining) + ' left with ' +
            daysLeft + (daysLeft === 1 ? ' day' : ' days') + ' to go, and the plan is ' +
            formatMoney(metrics.planned) + '/month.'
        }));
      }
    }
    return alerts;
  }

  function collect(input, options) {
    const H = helpers();
    const source = input || {};
    const transactions = Array.isArray(source.transactions) ? source.transactions : [];
    const accounts = Array.isArray(source.accounts) ? source.accounts : [];
    const loans = Array.isArray(source.loans) ? source.loans : [];
    const goals = Array.isArray(source.goals) ? source.goals : [];
    const budget = source.budget || null;
    const today = todayParts(H.VMCashflow, source.today);
    const opts = options || {};

    // Thresholds are advisory, so clamp to ranges that cannot produce nonsense.
    const budgetPct = optionNumber(opts, 'budgetPct', 80, 1, 200, false);
    const spikeRatio = optionNumber(opts, 'spikeRatio', 2, 1, 10, false);
    const minSpikeAmount = optionNumber(opts, 'minSpikeAmount', 1000, 0, 1000000000, false);
    const lookbackMonths = optionNumber(opts, 'lookbackMonths', 3, 1, 12, true);
    const lowBalanceDays = optionNumber(opts, 'lowBalanceDays', 14, 0, 365, true);
    const forecastDays = optionNumber(opts, 'forecastDays', 90, 1, 365, true);
    const formatMoney = typeof opts.formatMoney === 'function' ? opts.formatMoney : defaultMoney;

    const month = H.VMBudgetMath.monthKey(today.date);
    const found = []
      .concat(budgetAlerts(H.VMBudgetMath, transactions, budget, month, budgetPct, formatMoney))
      .concat(cashflowAlerts(H.VMCashflow, transactions, accounts, loans, today, forecastDays, lowBalanceDays))
      .concat(spikeAlerts(H.VMInsightMath, transactions, month, lookbackMonths, spikeRatio, minSpikeAmount, formatMoney))
      .concat(goalAlerts(H.VMRecordsMath, goals, today, H.VMCashflow, formatMoney));

    const seen = new Set();
    const alerts = [];
    for (const alert of found) {
      if (!alert || seen.has(alert.id)) continue;
      seen.add(alert.id);
      alerts.push(alert);
    }
    alerts.sort((a, b) => (
      SEVERITY_PRIORITY[a.severity] - SEVERITY_PRIORITY[b.severity] ||
      TYPE_PRIORITY[a.type] - TYPE_PRIORITY[b.type] ||
      (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0))
    ));

    const byType = { budget: 0, cashflow: 0, spike: 0, goal: 0 };
    let critical = 0;
    let warn = 0;
    for (const alert of alerts) {
      byType[alert.type] += 1;
      if (alert.severity === 'critical') critical += 1;
      else warn += 1;
    }
    return {
      generatedAt: today.iso,
      count: alerts.length,
      alerts,
      summary: { total: alerts.length, critical, warn, byType }
    };
  }

  const API = { collect, cashBalance };
  if (typeof window !== 'undefined') window.VMAlerts = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
