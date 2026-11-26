// budget-baseline.js — pure, on-device budget starting point from recorded
// expenses in the three complete calendar months before the injected day.
// Callers inject the rows and `today`; this module never reads the clock,
// storage, network, DOM, timers or console. It returns only fixed labels and
// rounded numbers: no dates, notes, account names, ids or profile data.

(function () {
  'use strict';

  const MONTHS = 3;
  const MAX_ROWS_INSPECTED = 100000;
  const LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const ISO_ROW = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s][\s\S]*)?$/;
  const ISO_TODAY = /^\d{4}-\d{2}-\d{2}$/;
  const NO_HISTORY = 'Not enough history for a starting point.';
  const COMPLETE = 'Recorded average from three complete months. A starting point you choose, not a target or advice.';

  // Exactly the seven existing budget categories, in the existing order.
  const SAFE_CATEGORIES = Object.freeze([
    Object.freeze({ key: 'food', label: 'Food & dining' }),
    Object.freeze({ key: 'transport', label: 'Transport' }),
    Object.freeze({ key: 'shopping', label: 'Shopping' }),
    Object.freeze({ key: 'bills', label: 'Bills & utilities' }),
    Object.freeze({ key: 'health', label: 'Health' }),
    Object.freeze({ key: 'entertainment', label: 'Entertainment' }),
    Object.freeze({ key: 'other', label: 'Other' })
  ]);
  const KEYS = SAFE_CATEGORIES.map(function (category) { return category.key; });

  // Every read from caller-owned data goes through safeProp: hostile getters
  // and proxies are treated as absent fields, never as thrown errors.
  function safeProp(obj, key) {
    try {
      return obj === null || obj === undefined ? undefined : obj[key];
    } catch (error) {
      return undefined;
    }
  }

  function isArray(value) {
    try { return Array.isArray(value); } catch (error) { return false; }
  }

  function isRecord(value) {
    try {
      return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    } catch (error) {
      return false;
    }
  }

  function leap(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }

  function monthLength(year, month) {
    return month === 2 && leap(year) ? 29 : LENGTHS[month - 1];
  }

  // Plain integer arithmetic on the calendar parts: no platform day conversion
  // or time zone can shift a month boundary. Longer row stamps keep the day.
  function parseIso(value) {
    if (typeof value !== 'string') return null;
    const match = ISO_ROW.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12) return null;
    if (day < 1 || day > monthLength(year, month)) return null;
    return { year, month, day };
  }

  // The injected reference day must be a plain calendar-valid day: no stamps,
  // no fallback and no clock read.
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
    if (isArray(input)) return input;
    if (isRecord(input)) {
      const listed = safeProp(input, 'transactions');
      if (isArray(listed)) return listed;
    }
    return [];
  }

  function newBucket() {
    const sums = Object.create(null);
    const counts = Object.create(null);
    KEYS.forEach(function (key) {
      sums[key] = 0;
      counts[key] = 0;
    });
    return { sums, counts, hasRows: false };
  }

  function emptyBuckets() {
    const buckets = [];
    for (let offset = 0; offset < MONTHS; offset += 1) buckets.push(newBucket());
    return buckets;
  }

  function finalize(buckets, coverage) {
    const complete = coverage === MONTHS;
    const categories = SAFE_CATEGORIES.map(function (category) {
      let sum = 0;
      let monthsWithSpend = 0;
      buckets.forEach(function (bucket) {
        sum += bucket.sums[category.key];
        if (bucket.counts[category.key] > 0) monthsWithSpend += 1;
      });
      return Object.freeze({
        key: category.key,
        label: category.label,
        average: round(sum / MONTHS, 2),
        monthsWithSpend
      });
    });
    let totalAverage = 0;
    categories.forEach(function (category) { totalAverage += category.average; });

    let message = NO_HISTORY;
    if (complete) message = COMPLETE;
    else if (coverage > 0) message = 'Building history — ' + coverage + ' of 3 complete months.';

    return Object.freeze({
      months: MONTHS,
      coverage,
      complete,
      categories: Object.freeze(categories),
      totalAverage: round(totalAverage, 2),
      message
    });
  }

  function build(input, options) {
    const opts = isRecord(options) ? options : {};
    const today = parseToday(safeProp(opts, 'today'));
    const buckets = emptyBuckets();
    if (today === null) return finalize(buckets, 0);

    const todayIndex = today.year * 12 + today.month - 1;
    const firstIndex = todayIndex - MONTHS;
    const rows = rowsFrom(input);
    const length = safeProp(rows, 'length');

    if (Number.isInteger(length) && length > 0) {
      const limit = Math.min(length, MAX_ROWS_INSPECTED);
      for (let position = 0; position < limit; position += 1) {
        const row = safeProp(rows, position);
        if (!isRecord(row)) continue;
        if (safeProp(row, 'type') !== 'expense') continue;
        const amount = positiveNumber(safeProp(row, 'amount'));
        if (amount === null) continue;
        const day = parseIso(safeProp(row, 'date'));
        if (day === null) continue;
        const rawCategory = safeProp(row, 'category');
        if (typeof rawCategory !== 'string') continue;
        const key = rawCategory.trim().toLowerCase();
        if (KEYS.indexOf(key) < 0) continue;
        const index = day.year * 12 + day.month - 1;
        if (index < firstIndex || index >= todayIndex) continue;
        const bucket = buckets[index - firstIndex];
        if (!bucket) continue;
        bucket.sums[key] += amount;
        bucket.counts[key] += 1;
        bucket.hasRows = true;
      }
    }

    let coverage = 0;
    buckets.forEach(function (bucket) { if (bucket.hasRows) coverage += 1; });
    return finalize(buckets, coverage);
  }

  window.VMBudgetBaseline = Object.freeze({ build, SAFE_CATEGORIES });
})();
