// progress-narrative.js — pure "month in review" story from the user's own
// records. It explains the last complete calendar month: what was recorded
// as income and spending, how net worth moved between two saved month-end
// snapshots, and the residual that recorded cash flow does not explain.
// No DOM, storage, network, timers or clock reads; inputs are never mutated.
// The residual is never called a return, growth or gain. Not advice.
// Exposes window.VMProgressNarrative.

(function () {
  'use strict';

  const LABELS = Object.freeze({
    salary: 'Salary', food: 'Food & dining', transport: 'Transport', shopping: 'Shopping',
    bills: 'Bills & utilities', health: 'Health', entertainment: 'Entertainment', other: 'Other'
  });
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  function num(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function round2(n) { return Math.round(n * 100) / 100; }

  function monthIndex(text) {
    const m = /^(\d{4})-(\d{2})$/.exec(typeof text === 'string' ? text : '');
    if (!m) return null;
    const mm = Number(m[2]);
    if (mm < 1 || mm > 12) return null;
    return Number(m[1]) * 12 + (mm - 1);
  }
  function monthText(index) {
    const y = Math.floor(index / 12);
    return y + '-' + String(index - y * 12 + 1).padStart(2, '0');
  }
  function monthName(index) { return MONTH_NAMES[index - Math.floor(index / 12) * 12]; }

  function dayOf(value) {
    if (window.VMCalendarDay) return window.VMCalendarDay.day(value);
    const s = typeof value === 'string' ? value.slice(0, 10) : '';
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  }

  function defaultMoney(n) {
    // Indian grouping: last three digits, then pairs (₹1,00,000).
    const s = String(Math.round(Math.abs(n)));
    const head = s.slice(0, -3);
    const grouped = head ? head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3) : s;
    return (n < 0 ? '−' : '') + '₹' + grouped;
  }

  function flows(transactions, firstIndex, lastIndex) {
    const byMonth = Object.create(null);
    (Array.isArray(transactions) ? transactions : []).forEach((t) => {
      if (!t || typeof t !== 'object') return;
      if (t.type !== 'income' && t.type !== 'expense') return;
      const day = dayOf(t.date);
      if (!day) return;
      const idx = monthIndex(day.slice(0, 7));
      if (idx === null || idx < firstIndex || idx > lastIndex) return;
      const amount = num(t.amount);
      if (amount === null || amount <= 0) return;
      const slot = byMonth[idx] || (byMonth[idx] = { income: 0, expense: 0, count: 0, cats: Object.create(null) });
      slot.count += 1;
      if (t.type === 'income') slot.income += amount;
      else {
        slot.expense += amount;
        const key = Object.prototype.hasOwnProperty.call(LABELS, t.category) ? t.category : 'other';
        slot.cats[key] = (slot.cats[key] || 0) + amount;
      }
    });
    return byMonth;
  }

  function historyValue(history, index) {
    const want = monthText(index);
    let found = null;
    (Array.isArray(history) ? history : []).forEach((row) => {
      if (!row || typeof row !== 'object' || row.month !== want) return;
      const v = num(row.value);
      if (v !== null && found === null) found = v;
    });
    return found;
  }

  // input: { today: 'YYYY-MM-DD', history: [{month, value}], transactions,
  //          budgetLimits: {category: limit} for the review month, format }
  function build(input) {
    const src = input && typeof input === 'object' ? input : {};
    const money = typeof src.format === 'function' ? src.format : defaultMoney;
    const today = dayOf(src.today);
    if (!today) return { state: 'invalid', lines: [], headline: '', next: null };
    const current = monthIndex(today.slice(0, 7));
    const review = current - 1;
    const label = monthName(review);
    const all = flows(src.transactions, review - 3, review);
    const m = all[review] || { income: 0, expense: 0, count: 0, cats: Object.create(null) };
    const income = round2(m.income);
    const expense = round2(m.expense);
    const kept = round2(income - expense);
    const savingsRate = income > 0 ? Math.round((kept / income) * 1000) / 10 : null;

    const priorMonths = [review - 1, review - 2, review - 3].filter((i) => all[i] && all[i].count > 0);
    const priorAvg = priorMonths.length
      ? round2(priorMonths.reduce((s, i) => s + all[i].expense, 0) / priorMonths.length)
      : null;
    const vsAverage = priorAvg && priorAvg > 0 && m.count > 0
      ? Math.round(((expense - priorAvg) / priorAvg) * 100)
      : null;

    const top = Object.keys(m.cats)
      .map((key) => ({ key, label: LABELS[key], amount: round2(m.cats[key]) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 2);

    const limits = src.budgetLimits && typeof src.budgetLimits === 'object' ? src.budgetLimits : {};
    const overBudget = Object.keys(LABELS)
      .map((key) => {
        const limit = num(limits[key]);
        const spent = round2(m.cats[key] || 0);
        return limit && limit > 0 && spent > limit
          ? { key, label: LABELS[key], spent, limit: round2(limit), over: round2(spent - limit) }
          : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.over - a.over);

    const endValue = historyValue(src.history, review);
    const startValue = historyValue(src.history, review - 1);
    const hasNetWorth = endValue !== null && startValue !== null;
    const netWorthChange = hasNetWorth ? round2(endValue - startValue) : null;
    const other = hasNetWorth ? round2(netWorthChange - kept) : null;

    const facts = {
      month: monthText(review), monthLabel: label, income, expense, kept, savingsRate,
      count: m.count, priorAverage: priorAvg, vsAverage, top, overBudget,
      netWorthChange, other, hasNetWorth
    };

    if (!m.count && !hasNetWorth) {
      return Object.assign({ state: 'empty', headline: '', lines: [], next: null }, facts);
    }

    let headline;
    if (hasNetWorth) {
      headline = netWorthChange > 0
        ? 'Net worth rose ' + money(netWorthChange) + ' in ' + label + '.'
        : (netWorthChange < 0
          ? 'Net worth fell ' + money(-netWorthChange) + ' in ' + label + '.'
          : 'Net worth held steady in ' + label + '.');
    } else if (kept >= 0) {
      headline = income > 0
        ? 'In ' + label + ' you kept ' + money(kept) + ' of ' + money(income) + ' income.'
        : 'In ' + label + ' you recorded ' + money(expense) + ' of spending.';
    } else {
      headline = 'In ' + label + ' you spent ' + money(-kept) + ' more than you recorded as income.';
    }

    const lines = [];
    if (m.count) {
      let line = 'Recorded: ' + money(income) + ' in, ' + money(expense) + ' out';
      if (savingsRate !== null) line += ' — a ' + savingsRate + '% savings rate';
      lines.push(line + '.');
    } else {
      lines.push('No income or spending was recorded in ' + label + '.');
    }
    if (hasNetWorth) {
      if (Math.abs(other) < 1) {
        lines.push('Recorded cash flow explains the whole change.');
      } else {
        lines.push((m.count ? 'Recorded cash flow explains ' + money(kept) + '; ' : '')
          + 'other change ' + (other > 0 ? '+' : '−') + money(Math.abs(other))
          + ' comes from investment values, loans and balance edits not recorded as transactions.');
      }
    }
    if (vsAverage !== null) {
      lines.push(vsAverage === 0
        ? 'Spending matched your previous ' + priorMonths.length + '-month average.'
        : 'Spending was ' + Math.abs(vsAverage) + '% ' + (vsAverage < 0 ? 'lower' : 'higher')
          + ' than your previous ' + (priorMonths.length === 1 ? 'month' : priorMonths.length + '-month average')
          + ' (' + money(priorAvg) + ').');
    }
    if (top.length) {
      lines.push('Most went to ' + top.map((t) => t.label + ' (' + money(t.amount) + ')').join(' and ') + '.');
    }
    if (overBudget.length) {
      lines.push('Over budget: ' + overBudget.slice(0, 2)
        .map((o) => o.label + ' by ' + money(o.over)).join(', ') + '.');
    }

    // One next step, from the facts above only.
    let next;
    if (overBudget.length) next = { label: 'Review your budget', href: '#budgetSection' };
    else if (kept < 0) next = { label: 'See where it went', href: '#spendingSection' };
    else if (expense > 0 && (m.cats.other || 0) / expense > 0.25) next = { label: 'Sort “Other” spending with rules', href: '#rulesSection' };
    else next = { label: 'Check your goal pace', href: '#paceSection' };

    return Object.assign({ state: hasNetWorth ? 'full' : 'flow', headline, lines, next }, facts);
  }

  window.VMProgressNarrative = Object.freeze({ build });
})();
