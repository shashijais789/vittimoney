// data-check.js — pure, on-device record-integrity review.
// Callers inject `today`; the module never reads a clock, DOM, storage, network,
// timers or console. Findings carry only fixed reasons and counts — never notes,
// account names, raw ids, filenames, categories, dates or amounts. No writes.

(function () {
  'use strict';

  const MAX_FINDINGS = 5;
  const WINDOW_MONTHS = 3;
  const LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;
  const ISO_TODAY = /^\d{4}-\d{2}-\d{2}$/;
  const ISO_MONTH = /^(\d{4})-(\d{2})$/;
  const EMPTY_MESSAGE = 'No record issues found. Checks run only on this device.';
  const REQUIRED_TODAY = 'requires options.today as a valid YYYY-MM-DD string.';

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

  function monthIndex(year, month) {
    return year * 12 + (month - 1);
  }

  // Plain integer arithmetic on calendar parts: no platform day conversion or
  // time zone can shift a boundary. Longer stamps keep their leading day.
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

  function parseToday(value) {
    if (typeof value !== 'string' || !ISO_TODAY.test(value)) return null;
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(5, 7));
    const day = Number(value.slice(8, 10));
    if (month < 1 || month > 12) return null;
    if (day < 1 || day > monthLength(year, month)) return null;
    return { year, month, day };
  }

  function parseMonth(value) {
    if (typeof value !== 'string') return null;
    const match = ISO_MONTH.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) return null;
    return { year, month };
  }

  function trimmed(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function normalised(value) {
    return trimmed(value).toLowerCase();
  }

  function numberFrom(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function positiveNumber(value) {
    const number = numberFrom(value);
    return number !== null && number > 0 ? number : null;
  }

  // A hostile array may throw on length or index reads; both are absent.
  function eachRow(values, visit) {
    if (!Array.isArray(values)) return 0;
    const length = safeProp(values, 'length');
    if (!Number.isInteger(length) || length < 0) return 0;
    for (let index = 0; index < length; index += 1) {
      visit(safeProp(values, index));
    }
    return length;
  }

  function validTransaction(row) {
    if (!isRecord(row)) return false;
    if (parseIso(safeProp(row, 'date')) === null) return false;
    if (positiveNumber(safeProp(row, 'amount')) === null) return false;
    const type = normalised(safeProp(row, 'type'));
    if (type !== 'income' && type !== 'expense') return false;
    return trimmed(safeProp(row, 'category')) !== '';
  }

  function finding(key, reason, count, target) {
    return { key, reason, count, target };
  }

  function build(input, options) {
    const source = isRecord(input) ? input : {};
    const opts = isRecord(options) ? options : {};
    const today = parseToday(safeProp(opts, 'today'));
    if (today === null) throw new Error(REQUIRED_TODAY);

    const validAccountIds = new Set();
    let checked = 0;

    checked += eachRow(safeProp(source, 'accounts'), function (row) {
      if (!isRecord(row)) return;
      const id = trimmed(safeProp(row, 'id'));
      if (id) validAccountIds.add(id);
    });

    let invalidTransactions = 0;
    let orphanAccounts = 0;
    checked += eachRow(safeProp(source, 'transactions'), function (row) {
      if (!validTransaction(row)) {
        invalidTransactions += 1;
        return;
      }
      const accountId = trimmed(safeProp(row, 'accountId'));
      if (accountId && !validAccountIds.has(accountId)) orphanAccounts += 1;
    });

    let failedImports = 0;
    checked += eachRow(safeProp(source, 'importBatches'), function (row) {
      if (!isRecord(row)) return;
      const status = normalised(safeProp(row, 'status'));
      if (status === 'failed' || status === 'rolled-back' || status === 'rolled back') {
        failedImports += 1;
      }
    });

    const lastIndex = monthIndex(today.year, today.month);
    const firstIndex = lastIndex - WINDOW_MONTHS;
    const snapshotMonths = new Set();
    checked += eachRow(safeProp(source, 'netWorthHistory'), function (row) {
      if (!isRecord(row)) return;
      let month = parseMonth(safeProp(row, 'month'));
      if (month === null) {
        const day = parseIso(safeProp(row, 'date'));
        if (day !== null) month = { year: day.year, month: day.month };
      }
      if (month === null) return;
      const index = monthIndex(month.year, month.month);
      if (index < firstIndex || index >= lastIndex) return;
      let value = numberFrom(safeProp(row, 'netWorth'));
      if (value === null) value = numberFrom(safeProp(row, 'value'));
      if (value === null) return;
      snapshotMonths.add(index);
    });

    // Fixed oldest→newest priority order. Only aggregate counts are emitted.
    const candidates = [];
    if (invalidTransactions > 0) {
      candidates.push(finding('invalid-transactions',
        'Transactions with missing or invalid fields', invalidTransactions, 'transactions'));
    }
    if (orphanAccounts > 0) {
      candidates.push(finding('orphan-accounts',
        'Transactions pointing to a missing account', orphanAccounts, 'transactions'));
    }
    if (failedImports > 0) {
      candidates.push(finding('failed-imports',
        'Imports that did not complete', failedImports, 'data'));
    }
    if (snapshotMonths.size < 2) {
      candidates.push(finding('thin-snapshots',
        'Net-worth history still building (fewer than two complete months; fills in on its own)', snapshotMonths.size, 'overview'));
    }

    const truncated = candidates.length > MAX_FINDINGS;
    const findings = candidates.slice(0, MAX_FINDINGS);
    const message = findings.length === 0
      ? EMPTY_MESSAGE
      : (findings.length === 1
        ? '1 area needs a quick review. Checks run only on this device.'
        : findings.length + ' areas need a quick review. Checks run only on this device.');

    return { checked, findings, truncated, message };
  }

  window.VMDataCheck = Object.freeze({ build: build });
}());
