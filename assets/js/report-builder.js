// report-builder.js — pure, on-device filtering, grouping and CSV encoding for
// custom reports. Every result is derived from injected records only: no DOM,
// storage, network, timers or clock reads. Inputs are never mutated.

(function () {
  'use strict';

  const CATEGORY = /^[a-z0-9_-]{1,32}$/;
  // Invisible Unicode separators and control characters can hide a formula
  // prefix from a casual review; neutralise those too.
  const FORMULA = /^[\s\u200B\u200C\u200D\u2060\uFEFF\x00-\x1F]*[=+\-@\t\r\n]/;
  const GROUP_MODES = ['category', 'account', 'month', 'type'];
  const MAX_ID = 80;
  const MAX_NOTE = 200;

  const DEFAULT_COLUMNS = [
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Type' },
    { key: 'category', label: 'Category' },
    { key: 'accountName', label: 'Account' },
    { key: 'note', label: 'Note' },
    { key: 'amount', label: 'Amount' }
  ];

  function asObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function round2(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
    const scaled = value * 100;
    if (!Number.isFinite(scaled)) return 0;
    const result = Math.round(scaled) / 100;
    return result === 0 ? 0 : result;
  }

  function money(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
      ? round2(value)
      : 0;
  }

  function daysInMonth(year, month) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return lengths[month - 1] || 0;
  }

  // One shared date boundary: a missing helper fails closed, never throws.
  // Calendar validation stays integer-only; impossible month/day pairs are
  // rejected and invalid values keep their existing '' contract.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  function isoDate(value) {
    const canonical = calendarDay(value);
    if (!canonical) return '';
    const year = parseInt(canonical.slice(0, 4), 10);
    const month = parseInt(canonical.slice(5, 7), 10);
    const day = parseInt(canonical.slice(8, 10), 10);
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return '';
    return canonical;
  }

  function boundedString(value, max) {
    return typeof value === 'string' ? value.slice(0, max) : '';
  }

  function safeCategory(value) {
    return typeof value === 'string' && CATEGORY.test(value) ? value : '';
  }

  function normalizeFilter(filter) {
    const source = asObject(filter);
    let type = '';
    if (source.type === 'income' || source.type === 'expense') {
      type = source.type;
    } else if (source.direction === 'in') {
      type = 'income';
    } else if (source.direction === 'out') {
      type = 'expense';
    }
    return {
      from: isoDate(source.from),
      to: isoDate(source.to),
      accountId: typeof source.accountId === 'string'
        ? source.accountId.trim().slice(0, MAX_ID)
        : '',
      category: safeCategory(source.category),
      type,
      groupBy: GROUP_MODES.indexOf(source.groupBy) > -1 ? source.groupBy : 'category'
    };
  }

  function accountNames(accounts) {
    const names = Object.create(null);
    if (!Array.isArray(accounts)) return names;
    accounts.forEach(function (entry) {
      if (!isRecord(entry)) return;
      const id = boundedString(entry.id, MAX_ID);
      names[id] = String(entry.name || '').trim().slice(0, MAX_ID);
    });
    return names;
  }

  function filterTransactions(transactions, accounts, filter) {
    if (!Array.isArray(transactions)) return [];
    const active = normalizeFilter(filter);
    const names = accountNames(accounts);
    const rows = [];

    transactions.forEach(function (entry) {
      if (!isRecord(entry)) return;
      const date = isoDate(entry.date);
      const amount = money(entry.amount);
      const type = entry.type === 'income' || entry.type === 'expense' ? entry.type : 'expense';
      const category = safeCategory(entry.category) || 'other';
      const accountId = boundedString(entry.accountId, MAX_ID);

      // ISO dates and months sort lexically, so plain string comparisons give
      // inclusive bounds without parsing a calendar value again.
      if (active.from && date < active.from) return;
      if (active.to && date > active.to) return;
      if (active.accountId && accountId !== active.accountId) return;
      if (active.category && category !== active.category) return;
      if (active.type && type !== active.type) return;

      rows.push({
        id: String(entry.id || '').slice(0, MAX_ID),
        date,
        month: date ? date.slice(0, 7) : '',
        type,
        amount,
        signedAmount: type === 'income' ? amount : round2(-amount),
        category,
        accountId,
        accountName: (accountId && names[accountId]) || 'Unassigned',
        note: String(entry.note || '').slice(0, MAX_NOTE)
      });
    });

    rows.sort(function (a, b) {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      if (a.id !== b.id) return a.id < b.id ? -1 : 1;
      return 0;
    });
    return rows;
  }

  function groupKey(row, mode) {
    if (mode === 'account') {
      return typeof row.accountName === 'string' && row.accountName
        ? row.accountName
        : 'Unassigned';
    }
    if (mode === 'month') {
      return typeof row.month === 'string' && row.month ? row.month : 'No date';
    }
    if (mode === 'type') {
      return row.type === 'income' || row.type === 'expense' ? row.type : 'expense';
    }
    return typeof row.category === 'string' && row.category ? row.category : 'other';
  }

  function groupLabel(key) {
    if (key === 'income') return 'Income';
    if (key === 'expense') return 'Expense';
    return key;
  }

  function summarize(rows, groupBy) {
    const list = Array.isArray(rows) ? rows : [];
    const mode = normalizeFilter({ groupBy }).groupBy;
    const buckets = Object.create(null);
    let income = 0;
    let expense = 0;

    list.forEach(function (entry) {
      const row = asObject(entry);
      const amount = money(row.amount);
      const type = row.type === 'income' ? 'income' : 'expense';
      if (type === 'income') income += amount;
      else expense += amount;

      const key = groupKey(row, mode);
      if (!buckets[key]) {
        buckets[key] = {
          key,
          label: groupLabel(key),
          income: 0,
          expense: 0,
          count: 0
        };
      }
      const bucket = buckets[key];
      if (type === 'income') bucket.income += amount;
      else bucket.expense += amount;
      bucket.count += 1;
    });

    const groups = Object.keys(buckets).map(function (key) {
      const bucket = buckets[key];
      return {
        key: bucket.key,
        label: bucket.label,
        income: round2(bucket.income),
        expense: round2(bucket.expense),
        net: round2(bucket.income - bucket.expense),
        count: bucket.count
      };
    });
    groups.sort(function (a, b) {
      if (a.key !== b.key) return a.key < b.key ? -1 : 1;
      if (a.label !== b.label) return a.label < b.label ? -1 : 1;
      return 0;
    });

    const totalIncome = round2(income);
    const totalExpense = round2(expense);
    return {
      totalIncome,
      totalExpense,
      net: round2(totalIncome - totalExpense),
      count: list.length,
      groupBy: mode,
      groups
    };
  }

  // Spreadsheet-safe cells: numeric values stay numeric, every string is
  // quoted, and leading formula characters are neutralised with an apostrophe.
  function csvCell(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
    let text;
    if (typeof value === 'string') text = value;
    else if (typeof value === 'boolean') text = String(value);
    else return '';
    if (FORMULA.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function effectiveColumns(columns) {
    if (!Array.isArray(columns) || columns.length === 0) return DEFAULT_COLUMNS;
    const selected = [];
    for (let i = 0; i < columns.length; i += 1) {
      const column = asObject(columns[i]);
      if (typeof column.key !== 'string' || !column.key) return DEFAULT_COLUMNS;
      selected.push({
        key: column.key,
        label: typeof column.label === 'string' && column.label ? column.label : column.key
      });
    }
    return selected;
  }

  function toCsv(rows, columns) {
    const selected = effectiveColumns(columns);
    const list = Array.isArray(rows) ? rows : [];
    const lines = [selected.map(function (column) {
      return csvCell(column.label);
    }).join(',')];
    list.forEach(function (entry) {
      const row = asObject(entry);
      lines.push(selected.map(function (column) {
        return csvCell(row[column.key]);
      }).join(','));
    });
    // No BOM: the renderer owns encoding. Lines are CRLF-joined for spreadsheets.
    return lines.join('\r\n');
  }

  function safeFileName(date) {
    return 'vittimoney-report-' + (isoDate(date) || 'export') + '.csv';
  }

  const API = {
    normalizeFilter,
    filterTransactions,
    summarize,
    csvCell,
    toCsv,
    safeFileName
  };
  window.VMReportMath = API;
})();
