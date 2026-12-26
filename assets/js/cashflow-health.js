// cashflow-health.js — pure, on-device cash-flow health snapshot.
// Callers inject `today`; this module never reads the clock, storage, network,
// DOM, timers or console. It returns only fixed labels and numbers: no notes,
// categories, account names, record ids or profile data. Inputs are untouched.

(function () {
  'use strict';

  const MONTHS = 3;
  const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;
  const ISO_TODAY = /^\d{4}-\d{2}-\d{2}$/;

  // Every read from caller-owned data goes through safeProp: hostile getters
  // and proxies are treated as absent fields, never as thrown errors.
  function safeProp(obj, key) {
    try {
      return obj === null || obj === undefined ? undefined : obj[key];
    } catch (error) {
      return undefined;
    }
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function leap(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }

  function monthLength(year, month) {
    return month === 2 && leap(year) ? 29 : LENGTHS[month - 1];
  }

  // Plain integer arithmetic on the calendar parts; no platform day conversion
  // or time zone can shift a month boundary. Longer ISO stamps keep the day.
  function parseIso(value) {
    if (typeof value !== 'string') return null;
    const match = ISO_DAY.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12) return null;
    if (day < 1 || day > monthLength(year, month)) return null;
    return { year, month, day };
  }

  // The injected reference day must be a plain calendar-valid day: no stamps,
  // no fallback, no clock read. Rows may still use permissive ISO stamps.
  function parseToday(value) {
    if (typeof value !== 'string' || !ISO_TODAY.test(value)) return null;
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(5, 7));
    const day = Number(value.slice(8, 10));
    if (month < 1 || month > 12 || day < 1 || day > monthLength(year, month)) return null;
    return { year, month, day };
  }

  function positiveNumber(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  function round(value, places) {
    if (!Number.isFinite(value)) return 0;
    const scale = places === 2 ? 100 : 10;
    const sign = value < 0 ? -1 : 1;
    const rounded = sign * Math.round((Math.abs(value) + Number.EPSILON) * scale) / scale;
    return rounded === 0 ? 0 : rounded;
  }

  function rowsFrom(input) {
    if (Array.isArray(input)) return input;
    if (isRecord(input)) {
      const listed = safeProp(input, 'transactions');
      if (Array.isArray(listed)) return listed;
    }
    return [];
  }

  function build(input, options) {
    const opts = isRecord(options) ? options : {};
    const today = parseToday(safeProp(opts, 'today'));
    if (today === null) throw new Error('requires options.today as a valid YYYY-MM-DD string.');
    const todayIndex = today.year * 12 + today.month - 1;
    const firstIndex = todayIndex - MONTHS;

    const buckets = [];
    for (let offset = 0; offset < MONTHS; offset += 1) {
      const index = firstIndex + offset;
      const year = Math.floor(index / 12);
      const month = index % 12 + 1;
      buckets.push({
        key: year + '-' + String(month).padStart(2, '0'),
        label: NAMES[month - 1] + ' ' + year,
        income: 0,
        expenses: 0,
        hasRows: false
      });
    }

    const rows = rowsFrom(input);
    const length = safeProp(rows, 'length');
    if (Number.isInteger(length) && length > 0) {
      for (let position = 0; position < length; position += 1) {
        const row = safeProp(rows, position);
        if (!isRecord(row)) continue;
        const rawType = safeProp(row, 'type');
        if (typeof rawType !== 'string') continue;
        const type = rawType.trim().toLowerCase();
        if (type !== 'income' && type !== 'expense') continue;
        const amount = positiveNumber(safeProp(row, 'amount'));
        if (amount === null) continue;
        const day = parseIso(safeProp(row, 'date'));
        if (day === null) continue;
        const index = day.year * 12 + day.month - 1;
        if (index < firstIndex || index >= todayIndex) continue;
        const bucket = buckets[index - firstIndex];
        bucket.hasRows = true;
        if (type === 'income') bucket.income += amount;
        else bucket.expenses += amount;
      }
    }

    let incomeTotal = 0;
    let expenseTotal = 0;
    let coverage = 0;
    const months = buckets.map(function (bucket) {
      incomeTotal += bucket.income;
      expenseTotal += bucket.expenses;
      if (bucket.hasRows) coverage += 1;
      return {
        key: bucket.key,
        label: bucket.label,
        income: round(bucket.income, 2),
        expenses: round(bucket.expenses, 2),
        net: round(bucket.income - bucket.expenses, 2)
      };
    });

    // Average over the months that have records. Dividing by three when only
    // one or two months are recorded makes income look lower than it is.
    const divisor = Math.max(1, coverage);
    const avgIncome = incomeTotal / divisor;
    const noRecords = coverage === 0;
    const averages = {
      income: round(avgIncome, 2),
      expenses: round(expenseTotal / divisor, 2),
      net: round((incomeTotal - expenseTotal) / divisor, 2)
    };

    const savingsRate = avgIncome > 0
      ? round((incomeTotal - expenseTotal) / incomeTotal * 100, 1)
      : null;
    let savingsBand;
    if (noRecords) savingsBand = 'no records';
    else if (avgIncome <= 0) savingsBand = 'spending above income';
    else if (savingsRate >= 20) savingsBand = 'healthy';
    else if (savingsRate >= 0) savingsBand = 'thin';
    else savingsBand = 'spending above income';

    let volatility = null;
    // Volatility compares recorded months with each other, so it needs two.
    if (avgIncome > 0 && averages.income > 0 && coverage >= 2) {
      let minNet = Infinity;
      let maxNet = -Infinity;
      months.filter(function (month, i) { return buckets[i].hasRows; }).forEach(function (month) {
        if (month.net < minNet) minNet = month.net;
        if (month.net > maxNet) maxNet = month.net;
      });
      volatility = round((maxNet - minNet) / averages.income * 100, 1);
    }
    let volatilityBand;
    if (volatility === null) volatilityBand = 'no records';
    else if (volatility <= 15) volatilityBand = 'steady';
    else if (volatility <= 35) volatilityBand = 'mixed';
    else volatilityBand = 'variable';

    const complete = coverage === MONTHS;
    let message;
    if (noRecords) message = 'No recorded income or expenses in the last three complete months.';
    else if (!complete) message = 'Building history — ' + coverage + ' of 3 complete months.';
    else message = 'Based on recorded transactions in three complete months — descriptive only.';

    const nudge = !complete || noRecords || savingsRate === null ? null
      : 'Recorded savings rate is ' + savingsRate + '% across the three complete months.';

    return {
      months,
      averages,
      savingsRate,
      savingsBand,
      volatility,
      volatilityBand,
      coverage,
      complete,
      message,
      nudge
    };
  }

  const API = { build };
  window.VMCashflowHealth = API;
})();
