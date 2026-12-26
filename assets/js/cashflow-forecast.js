// cashflow-forecast.js — local-only planning math for VittiMoney.
// Pure functions over data the user already has in their encrypted store.
// Nothing here reads the network, writes storage, or sees a profile identity.
// Exposed as window.VMCashflow for the dashboard and for unit suites.

(function () {
  'use strict';

  const DAY_MS = 86400000;

  // One shared date boundary: a missing helper fails closed, never throws.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  function parseDate(value) {
    if (value instanceof Date) {
      return Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(calendarDay(value));
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const ms = Date.UTC(year, month - 1, day);
    const date = new Date(ms);
    // Reject impossible dates such as 2026-02-30 rather than silently rolling.
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return ms;
  }

  function iso(ms) {
    return new Date(ms).toISOString().slice(0, 10);
  }

  function addDays(ms, count) {
    return ms + count * DAY_MS;
  }

  function daysInMonth(year, monthIndex) {
    return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  }

  function addMonths(ms, count) {
    const date = new Date(ms);
    const year = date.getUTCFullYear();
    const monthIndex = date.getUTCMonth() + count;
    const targetYear = Math.floor(monthIndex / 12) + year;
    const targetMonth = ((monthIndex % 12) + 12) % 12;
    const day = Math.min(date.getUTCDate(), daysInMonth(targetYear, targetMonth));
    return Date.UTC(targetYear, targetMonth, day);
  }

  function safeNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  // Guard for callers that must not present a projection as data-derived.
  // A forecast needs both sides of the story: at least one positive income and
  // one positive expense dated inside the trailing window. Pure and closed:
  // no clock, DOM, storage or network, and the records are never mutated.
  function hasProjectionInputs(values, options) {
    if (!Array.isArray(values)) return false;
    const opts = options || {};
    const today = parseDate(opts.today);
    if (today === null || !Number.isFinite(today)) return false;
    const months = opts.months == null ? 3 : Number(opts.months);
    if (!Number.isFinite(months) || months < 1) return false;
    const from = iso(addMonths(today, -Math.floor(months)));
    const until = iso(today);
    let income = false;
    let expense = false;
    for (const record of values) {
      if (!record || typeof record !== 'object') continue;
      const at = parseDate(record.date);
      if (at === null || !Number.isFinite(at)) continue;
      const day = iso(at);
      if (day < from || day > until) continue;
      if (!(safeNumber(record.amount) > 0)) continue;
      if (record.type === 'income') income = true;
      else if (record.type === 'expense') expense = true;
      if (income && expense) return true;
    }
    return false;
  }

  function normaliseNote(note) {
    return String(note || '')
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function roundAmount(amount) {
    return Math.round(safeNumber(amount) * 100) / 100;
  }

  function groupKey(txn) {
    return String(txn.category || 'other') + '|' + normaliseNote(txn.note) + '|' + roundAmount(txn.amount);
  }

  function median(values) {
    if (!values.length) return 0;
    const sorted = values.slice().sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function cadence(days) {
    if (days <= 45) return 'monthly';
    if (days <= 100) return 'quarterly';
    if (days <= 400) return 'yearly';
    return null;
  }

  // Group repeated expenses by category + normalised note + exact amount.
  // Merchant suffixes, casing and reference numbers are stripped from notes;
  // a one-off payment never becomes a subscription.
  function detectRecurring(transactions, options) {
    const opts = options || {};
    const minOccurrences = Math.max(2, Number(opts.minOccurrences) || 2);
    const maxOccurrences = Number(opts.maxOccurrences) || 48;
    const groups = new Map();

    for (const txn of transactions || []) {
      if (!txn || txn.type !== 'expense') continue;
      const at = parseDate(txn.date);
      const amount = roundAmount(txn.amount);
      if (at === null || amount <= 0) continue;
      const key = groupKey(txn);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ at, amount, note: normaliseNote(txn.note), category: String(txn.category || 'other') });
    }

    const found = [];
    for (const [key, entries] of groups) {
      if (entries.length < minOccurrences || entries.length > maxOccurrences) continue;
      entries.sort((a, b) => a.at - b.at);
      const gaps = [];
      for (let i = 1; i < entries.length; i += 1) gaps.push((entries[i].at - entries[i - 1].at) / DAY_MS);
      const periodDays = median(gaps);
      const kind = cadence(periodDays);
      if (!kind) continue;
      // A plausible series has every gap near the median. A single huge gap
      // means the "repeat" was incidental, not a subscription.
      if (gaps.some((gap) => Math.abs(gap - periodDays) > Math.max(7, periodDays * 0.35))) continue;
      const last = entries[entries.length - 1];
      found.push({
        key,
        category: last.category,
        note: last.note,
        amount: last.amount,
        occurrences: entries.length,
        cadence: kind,
        periodDays: Math.round(periodDays * 10) / 10,
        lastDate: iso(last.at),
        nextDate: iso(addDays(last.at, Math.round(periodDays))),
        annual: Math.round(last.amount * (365 / periodDays) * 100) / 100,
        confidence: entries.length >= 3 ? 'high' : 'medium'
      });
    }
    return found.sort((a, b) => b.annual - a.annual || a.note.localeCompare(b.note));
  }

  // Average daily variable spend over the trailing window, excluding amounts
  // already attributed to a recurring series.
  function averageDailyVariable(transactions, options) {
    const opts = options || {};
    const today = parseDate(opts.today) || Date.now();
    const months = Math.max(1, Number(opts.months) || 3);
    const from = addMonths(today, -months);
    const recurringKeys = new Set((opts.recurring || []).map((item) => item.key));
    let total = 0;
    for (const txn of transactions || []) {
      if (!txn || txn.type !== 'expense') continue;
      const at = parseDate(txn.date);
      if (at === null || at < from || at > today) continue;
      if (recurringKeys.has(groupKey(txn))) continue;
      total += Math.max(0, safeNumber(txn.amount));
    }
    const days = Math.max(1, Math.round((today - from) / DAY_MS));
    return Math.round((total / days) * 100) / 100;
  }

  function monthlyIncome(transactions, options) {
    const opts = options || {};
    const months = Math.max(1, Number(opts.months) || 3);
    const today = parseDate(opts.today) || Date.now();
    const from = addMonths(today, -months);
    let total = 0;
    let count = 0;
    let day = Number(opts.incomeDay) || 1;
    for (const txn of transactions || []) {
      if (!txn || txn.type !== 'income') continue;
      const at = parseDate(txn.date);
      if (at === null || at < from || at > today) continue;
      const amount = Math.max(0, safeNumber(txn.amount));
      if (!amount) continue;
      total += amount;
      count += 1;
      if (count === 1) day = new Date(at).getUTCDate();
    }
    return { monthly: count ? Math.round((total / months) * 100) / 100 : 0, incomeDay: day };
  }

  function loanOutflows(loans, options) {
    const opts = options || {};
    const defaultDay = Number(opts.emiDay) || 1;
    return (loans || []).map((loan) => {
      let emi = safeNumber(loan.monthlyEmi != null ? loan.monthlyEmi : loan.emi);
      if (!emi) {
        const principal = safeNumber(loan.principal || loan.amount);
        const months = safeNumber(loan.months || loan.monthsRemaining || loan.tenureMonths || loan.years * 12);
        const rate = safeNumber(loan.rate || loan.annualRate) / 1200;
        emi = principal > 0 && months > 0
          ? (rate > 0 ? principal * rate / (1 - Math.pow(1 + rate, -months)) : principal / months)
          : 0;
      }
      return { amount: Math.max(0, Math.round(emi * 100) / 100), day: Math.min(28, Math.max(1, Number(loan.emiDay) || defaultDay)) };
    }).filter((item) => item.amount > 0);
  }

  // A simple, explainable 90-day projection. Every event is deterministic and
  // every input comes from the user's own records or explicit assumptions.
  function forecast(options) {
    const opts = options || {};
    const start = parseDate(opts.from);
    if (start === null) throw new Error('A valid start date is required.');
    const days = Math.min(365, Math.max(1, Number(opts.days) || 90));
    const opening = safeNumber(opts.openingBalance);
    const variable = Math.max(0, safeNumber(opts.averageDailyVariable));
    const income = Math.max(0, safeNumber(opts.monthlyIncome));
    const incomeDay = Math.min(28, Math.max(1, Number(opts.incomeDay) || 1));
    const loans = loanOutflows(opts.loans, { emiDay: opts.emiDay });
    const recurring = (opts.recurring || []).map((item) => ({
      nextDate: parseDate(item.nextDate),
      periodDays: Math.max(1, Number(item.periodDays) || 30),
      amount: Math.max(0, safeNumber(item.amount)),
      cadence: item.cadence
    })).filter((item) => item.nextDate !== null && item.amount > 0);

    const variableAccumulator = { value: 0 };
    let balance = opening;
    const series = [];
    let firstLowBalance = null;
    let minBalance = opening;

    for (let i = 0; i < days; i += 1) {
      const ms = addDays(start, i);
      const date = new Date(ms);
      let inflow = 0;
      let outflow = 0;

      if (income > 0 && date.getUTCDate() === incomeDay) inflow += income;
      for (const loan of loans) if (date.getUTCDate() === loan.day) outflow += loan.amount;

      for (const item of recurring) {
        const elapsed = Math.round((ms - item.nextDate) / DAY_MS);
        if (elapsed >= 0 && elapsed % Math.round(item.periodDays) === 0) outflow += item.amount;
      }

      variableAccumulator.value += variable;
      const dailyVariable = Math.floor(variableAccumulator.value);
      variableAccumulator.value -= dailyVariable;
      outflow += dailyVariable;

      balance = Math.round((balance + inflow - outflow) * 100) / 100;
      if (balance < 0 && !firstLowBalance) firstLowBalance = iso(ms);
      if (balance < minBalance) minBalance = balance;
      series.push({ date: iso(ms), balance, inflow: Math.round(inflow * 100) / 100, outflow: Math.round(outflow * 100) / 100 });
    }

    const week = series.slice(0, Math.min(7, series.length));
    const weekLow = week.length ? Math.min.apply(null, week.map((point) => point.balance)) : opening;
    return {
      days,
      series,
      opening,
      endingBalance: balance,
      minBalance,
      firstLowBalance,
      safeToSpend: Math.max(0, Math.round((weekLow - variable * 7) * 100) / 100)
    };
  }

  // Three-to-five factual observations plus one suggested action. Category
  // labels only: no merchant notes, amounts tied to a person, or profile data.
  // Whole rupees with Indian digit grouping, e.g. ₹3,49,443.
  function rupees(value) {
    const n = Math.round(safeNumber(value));
    return (n < 0 ? '-₹' : '₹') + Math.abs(n).toLocaleString('en-IN');
  }

  function briefing(options) {
    const opts = options || {};
    const cards = [];
    const income = Math.max(0, safeNumber(opts.income));
    const expenses = Math.max(0, safeNumber(opts.expenses));
    if (income > 0) {
      const rate = Math.round(((income - expenses) / income) * 1000) / 10;
      cards.push({
        id: 'savings-rate',
        tone: rate >= 20 ? 'good' : rate >= 0 ? 'info' : 'warn',
        title: 'Savings rate',
        detail: rate + '% of your usual monthly income is left after this month’s recorded expenses so far.'
      });
    }
    const recurring = opts.recurring || [];
    if (recurring.length) {
      const annual = recurring.reduce((sum, item) => sum + Math.max(0, safeNumber(item.annual)), 0);
      cards.push({
        id: 'recurring',
        tone: annual > income * 3 ? 'warn' : 'info',
        title: 'Recurring commitments',
        detail: rupees(annual) + ' a year (' + rupees(annual / 12) + ' a month) across ' + recurring.length
          + ' detected series. Review them once a quarter.'
      });
    }
    const top = opts.topCategory;
    if (top && top.amount > 0) {
      cards.push({
        id: 'top-category',
        tone: top.pct > 40 ? 'warn' : 'info',
        title: 'Largest spending category',
        detail: top.label + ' is ' + top.pct + '% of this month’s spend.'
      });
    }
    const result = opts.forecast;
    if (result && result.firstLowBalance) {
      cards.push({
        id: 'cashflow-warning',
        tone: 'warn',
        title: 'Cash-flow watch',
        detail: 'At current patterns your balance goes below zero around ' + result.firstLowBalance + '.'
      });
    } else if (result) {
      cards.push({
        id: 'cashflow-ok',
        tone: 'good',
        title: 'Cash-flow runway',
        detail: 'No shortfall projected in the next ' + result.days + ' days at current patterns.'
      });
    }
    const goals = opts.goals || [];
    const offPace = goals.find((goal) => safeNumber(goal.monthly) * Math.max(0, safeNumber(goal.monthsRemaining)) < Math.max(0, safeNumber(goal.remaining)));
    if (offPace) {
      cards.push({
        id: 'goal-pace',
        tone: 'warn',
        title: 'Goal needs attention',
        detail: 'At the current monthly amount, ' + String(offPace.name || 'a goal') + ' will not reach its target on time.'
      });
    }
    return {
      cards: cards.slice(0, 5),
      action: result && result.firstLowBalance
        ? { label: 'Review your monthly budget', href: '#budgetSection' }
        : { label: 'Run a SIP goal calculation', href: '../dashboard/tools/sip-goal/index.html' }
    };
  }

  // What can be spent this week without touching what is already committed.
  // The projection already takes out income, EMIs, recurring bills and the
  // usual daily spend, so the lowest balance before the next pay day is the
  // true spare money for this pay cycle. Card dues and planned goal
  // contributions are set aside first, and the rest is shared across the
  // weeks left before pay day. When a monthly budget exists, the week's share
  // of what is left in it is the cap, because that is the user's own plan.
  function weeklySafeToSpend(options) {
    const opts = options || {};
    const series = (opts.forecast && opts.forecast.series) || [];
    let payIndex = -1;
    for (let i = 1; i < series.length; i += 1) {
      if (series[i] && series[i].inflow > 0) { payIndex = i; break; }
    }
    const cycleDays = payIndex > 0 ? payIndex : Math.min(30, series.length || 30);
    const cycle = series.slice(0, Math.max(1, cycleDays));
    const opening = safeNumber(opts.forecast && opts.forecast.opening);
    const low = cycle.length ? Math.min.apply(null, cycle.map((p) => p.balance)) : opening;
    const reserve = Math.max(0, safeNumber(opts.cardDues)) + Math.max(0, safeNumber(opts.goalReserve));
    const headroom = Math.max(0, low - reserve);
    const weekShare = Math.min(7, cycleDays) / Math.max(1, cycleDays);
    const cash = headroom * weekShare;
    let amount = cash;
    let basis = 'cash';
    if (opts.budgetRemaining != null && Number.isFinite(Number(opts.budgetRemaining))) {
      const daysLeft = Math.max(1, Number(opts.daysLeftInMonth) || 1);
      const budgetWeek = Math.max(0, Number(opts.budgetRemaining)) * Math.min(7, daysLeft) / daysLeft;
      if (budgetWeek <= cash) { amount = budgetWeek; basis = 'budget'; }
    } else if (opts.monthlySurplus != null && Number.isFinite(Number(opts.monthlySurplus))) {
      // No budget yet: a week's share of what a month leaves after fixed
      // costs and goal savings, so savings sitting in the account are not
      // shown as spending money.
      const surplusWeek = Math.max(0, Number(opts.monthlySurplus)) * 7 / 30.44;
      if (surplusWeek <= cash) { amount = surplusWeek; basis = 'surplus'; }
    }
    return {
      amount: Math.round(amount),
      basis,
      payday: payIndex > 0 ? series[payIndex].date : null,
      daysToPayday: payIndex > 0 ? payIndex : null,
      reserve: Math.round(reserve)
    };
  }

  const API = {
    parseDate, iso, addDays, addMonths, daysInMonth, normaliseNote, groupKey, median,
    hasProjectionInputs, detectRecurring, averageDailyVariable, monthlyIncome,
    loanOutflows, forecast, briefing, weeklySafeToSpend
  };

  if (typeof window !== 'undefined') window.VMCashflow = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
