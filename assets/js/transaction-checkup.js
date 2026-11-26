// transaction-checkup.js — pure, local-only check-up engine.
// Callers inject `today`; this module never reads the clock, DOM, storage or
// network. Findings carry only category, amount, date, reason and href — never
// notes, account names, record ids or profile data.

(function () {
  'use strict';

  const DUPLICATE_WINDOW = 7;
  const STALE_AFTER_DAYS = 14;
  const MAX_FINDINGS = 3;
  const DUPLICATE_REASON = 'Two similar expenses within 7 days.';
  const STALE_REASON = 'No recent entry — review if still active.';
  const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  function compareText(a, b) {
    return a < b ? -1 : (a > b ? 1 : 0);
  }

  // Hostile records may define getters that throw; treat those fields as absent.
  function safeProp(obj, key) {
    try {
      return obj === null || obj === undefined ? undefined : obj[key];
    } catch (error) {
      return undefined;
    }
  }

  function isLeapYear(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }

  function monthLength(year, month) {
    if (month === 2 && isLeapYear(year)) return 29;
    return MONTH_LENGTHS[month - 1] || 0;
  }

  // One shared date boundary: a missing helper fails closed, never throws.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  // Civil day to an integer day number, with no clock or platform date object.
  function parseDay(value) {
    if (typeof value !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(calendarDay(value));
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > monthLength(year, month)) return null;
    const shiftedYear = year - (month <= 2 ? 1 : 0);
    const era = Math.floor(shiftedYear / 400);
    const yearOfEra = shiftedYear - era * 400;
    const shiftedMonth = month + (month > 2 ? -3 : 9);
    const dayOfYear = Math.floor((153 * shiftedMonth + 2) / 5) + day - 1;
    const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
    return era * 146097 + dayOfEra - 719468;
  }

  function cleanText(value) {
    if (typeof value !== 'string') return '';
    return value.trim().replace(/\s+/g, ' ');
  }

  function categoryKey(value) {
    return cleanText(value).toLowerCase();
  }

  // Static literal tokens only: no caller string is ever turned into a pattern.
  function normaliseNote(value) {
    if (typeof value !== 'string') return '';
    let text = value.trim().toLowerCase();
    if (!text) return '';
    text = text.replace(/\b(?:ref|reference|txn|transaction|utr|upi ref|order|invoice|bill no|bill number|payment id|id)\b\s*[:#=\-]?\s*[a-z0-9]+\b/g, ' ');
    text = text.replace(/\([^)]*\b(?:ref|utr|txn|order|invoice|id)\b[^)]*\)/g, ' ');
    text = text.replace(/[#*]+\s*[a-z0-9]+\b/g, ' ');
    text = text.replace(/[^a-z0-9]+/g, ' ');
    return text.replace(/\s+/g, ' ').trim();
  }

  function roundAmount(value) {
    if (typeof value === 'boolean') return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return null;
    const rounded = Math.round((number + Number.EPSILON) * 100) / 100;
    if (!Number.isFinite(rounded) || rounded <= 0) return null;
    return rounded;
  }

  function parseTransactions(values) {
    const rows = [];
    if (!Array.isArray(values)) return rows;
    const length = safeProp(values, 'length');
    for (let index = 0; index < length; index += 1) {
      const raw = safeProp(values, index);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const type = safeProp(raw, 'type');
      if (type !== 'expense') continue;
      const dateValue = safeProp(raw, 'date');
      const amountValue = safeProp(raw, 'amount');
      const categoryValue = safeProp(raw, 'category');
      const noteValue = safeProp(raw, 'note');
      const accountValue = safeProp(raw, 'accountId');
      const day = parseDay(dateValue);
      const amount = roundAmount(amountValue);
      const category = cleanText(categoryValue);
      const categoryNorm = categoryKey(categoryValue);
      const note = normaliseNote(noteValue);
      const account = cleanText(accountValue);
      if (day === null || amount === null || !category || !categoryNorm || note.length < 3 || !account) continue;
      rows.push({
        day,
        date: calendarDay(dateValue),
        category,
        categoryNorm,
        note,
        amount,
        account,
        signature: categoryNorm + '|' + note + '|' + String(amount),
        index
      });
    }
    rows.sort((a, b) => a.day - b.day || a.index - b.index);
    return rows;
  }

  function keyParts(key) {
    if (typeof key !== 'string') return null;
    const parts = key.split('|');
    return {
      category: categoryKey(parts[0]),
      note: normaliseNote(parts[1]),
      amount: roundAmount(parts[2])
    };
  }

  function parseRecurring(values) {
    const items = [];
    if (!Array.isArray(values)) return items;
    const length = safeProp(values, 'length');
    for (let index = 0; index < length; index += 1) {
      const raw = safeProp(values, index);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const key = safeProp(raw, 'key');
      const categoryValue = safeProp(raw, 'category');
      const noteValue = safeProp(raw, 'note');
      const amountValue = safeProp(raw, 'amount');
      const nextDate = safeProp(raw, 'nextDate');
      const fromKey = keyParts(key);
      const category = typeof categoryValue === 'string' ? cleanText(categoryValue) : (fromKey && fromKey.category) || '';
      const note = typeof noteValue === 'string' ? normaliseNote(noteValue) : (fromKey && fromKey.note) || '';
      const ownAmount = roundAmount(amountValue);
      const amount = ownAmount !== null ? ownAmount : (fromKey && fromKey.amount) || null;
      const day = parseDay(nextDate);
      if (!category || !note || amount === null || day === null) continue;
      items.push({
        day,
        date: calendarDay(nextDate),
        category,
        note,
        amount,
        signature: category.toLowerCase() + '|' + note + '|' + String(amount),
        index
      });
    }
    return items;
  }

  function finding(kind, category, amount, date, reason, href) {
    return { kind, category, amount, date, reason, href };
  }

  function detectDuplicates(rows, recurring) {
    const fullKeys = new Set(recurring.map((item) => item.signature));
    const used = new Set();
    const pairs = [];

    for (let first = 0; first < rows.length; first += 1) {
      if (used.has(first)) continue;
      const left = rows[first];
      if (fullKeys.has(left.signature)) continue;
      for (let second = first + 1; second < rows.length; second += 1) {
        if (used.has(second)) continue;
        const right = rows[second];
        if (right.day - left.day > DUPLICATE_WINDOW) break;
        if (fullKeys.has(right.signature)) continue;
        if (left.account !== right.account || left.categoryNorm !== right.categoryNorm ||
            left.amount !== right.amount || left.note !== right.note) continue;
        // A row joins only one pair, so three similar rows never double-count.
        used.add(first);
        used.add(second);
        pairs.push({
          day: right.day,
          date: right.date,
          category: left.category,
          amount: left.amount,
          index: first
        });
        break;
      }
    }

    pairs.sort((a, b) => (
      b.day - a.day || b.amount - a.amount || compareText(a.category, b.category) || a.index - b.index
    ));
    return {
      findings: pairs.slice(0, MAX_FINDINGS).map((pair) => (
        finding('duplicate', pair.category, pair.amount, pair.date, DUPLICATE_REASON, '#transactionsSection')
      )),
      truncated: pairs.length > MAX_FINDINGS
    };
  }

  function detectStale(recurring, today) {
    const found = [];
    for (const item of recurring) {
      if (today - item.day <= STALE_AFTER_DAYS) continue;
      found.push(item);
    }
    found.sort((a, b) => (
      b.day - a.day || b.amount - a.amount || compareText(a.category, b.category) || a.index - b.index
    ));
    return {
      findings: found.slice(0, MAX_FINDINGS).map((item) => (
        finding('recurring', item.category, item.amount, item.date, STALE_REASON, '#outlookSection')
      )),
      truncated: found.length > MAX_FINDINGS
    };
  }

  function build(input, options) {
    const today = safeProp(options, 'today');
    const todayDay = parseDay(today);
    if (todayDay === null) {
      throw new Error('VMTransactionCheckup.build requires options.today as a valid YYYY-MM-DD string.');
    }
    const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    const recurring = parseRecurring(safeProp(source, 'recurring'));
    const duplicates = detectDuplicates(parseTransactions(safeProp(source, 'transactions')), recurring);
    const stale = detectStale(recurring, todayDay);
    return {
      duplicates: duplicates.findings,
      staleRecurring: stale.findings,
      meta: {
        duplicateCount: duplicates.findings.length,
        staleCount: stale.findings.length,
        duplicateTruncated: duplicates.truncated,
        staleTruncated: stale.truncated
      }
    };
  }

  const API = { build };
  if (typeof window !== 'undefined') window.VMTransactionCheckup = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
