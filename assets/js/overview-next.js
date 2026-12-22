// overview-next.js — deterministic Overview next-action cards.
// The caller injects arrays and an optional cash-flow summary; this module
// reads nothing else. No clock, DOM, storage, network, timers or console.
// It emits only fixed local strings and allowlisted in-page hrefs: no account
// names, notes, record ids, dates, amounts or categories ever reach a card.

(function () {
  'use strict';

  const SAFE_HREFS = Object.freeze(new Set([
    '#accountsSection',
    '#transactionsSection',
    '#cashflowHealthSection',
    '#backupCheckSection'
  ]));
  const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;
  const ISO_TODAY = /^(\d{4})-(\d{2})-(\d{2})$/;
  const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const COVERAGE_MONTHS = 3;
  const FALLBACK_HREF = '#alertsSection';
  // Only the existence of a valid row matters, so a hostile claimed length
  // cannot turn a selection into an unbounded loop.
  const MAX_ROWS_INSPECTED = 100000;

  // Every read from caller-owned data goes through safeProp: hostile getters
  // and proxies are treated as absent fields, never as thrown errors.
  function safeProp(value, key) {
    try {
      return value === null || value === undefined ? undefined : value[key];
    } catch (error) {
      return undefined;
    }
  }

  function plainLength(list) {
    if (!Array.isArray(list)) return 0;
    const length = safeProp(list, 'length');
    return Number.isSafeInteger(length) && length >= 0 ? length : 0;
  }

  function isRow(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  // One shared date boundary: a missing helper fails closed, never throws.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  function leapYear(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }

  function monthLength(year, month) {
    return month === 2 && leapYear(year) ? 29 : MONTH_LENGTHS[month - 1];
  }

  // Strict for the injected reference day, permissive for row stamps. Plain
  // calendar arithmetic keeps month boundaries free of time-zone drift.
  function parseCalendarDay(value, strict) {
    if (typeof value !== 'string') return null;
    const match = strict ? ISO_TODAY.exec(value) : ISO_DAY.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12) return null;
    if (day < 1 || day > monthLength(year, month)) return null;
    return { year, month };
  }

  function isPositiveAmount(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return false;
    if (typeof value === 'string' && value.trim() === '') return false;
    const amount = Number(value);
    return Number.isFinite(amount) && amount > 0;
  }

  // A revoked proxy can throw even from Array.isArray; skip it like any other
  // unreadable row instead of discarding coverage collected so far.
  function isCoverageRow(value) {
    try {
      return isRow(value);
    } catch (error) {
      return false;
    }
  }

  // Accept a bare array or a record carrying one, as the cash-flow engine does.
  function coverageRows(input) {
    if (Array.isArray(input)) return input;
    if (isRow(input)) {
      const listed = safeProp(input, 'transactions');
      if (Array.isArray(listed)) return listed;
    }
    return [];
  }

  function hasTransaction(input) {
    const rows = safeProp(input, 'transactions');
    if (!Array.isArray(rows)) return false;
    const length = Math.min(plainLength(rows), MAX_ROWS_INSPECTED);
    for (let index = 0; index < length; index += 1) {
      const row = safeProp(rows, index);
      if (!isRow(row)) continue;
      const type = safeProp(row, 'type');
      if (type !== 'income' && type !== 'expense') continue;
      const rawAmount = safeProp(row, 'amount');
      if (typeof rawAmount !== 'number' && typeof rawAmount !== 'string') continue;
      const amount = Number(rawAmount);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const date = safeProp(row, 'date');
      if (typeof date !== 'string' || !calendarDay(date).slice(0, 7)) continue;
      return true;
    }
    return false;
  }

  function normalizedCoverage(summary) {
    const raw = safeProp(summary, 'coverage');
    if (typeof raw !== 'number' && typeof raw !== 'string') return 0;
    const value = Number(raw);
    if (!Number.isFinite(value)) return 0;
    return Math.min(3, Math.max(0, Math.trunc(value)));
  }

  // Pure counterpart of the cash-flow engine's coverage: only the number of
  // complete calendar months with one qualifying row, never their content.
  // Invalid reference days and hostile data fail soft to zero coverage.
  function cashflowCoverage(transactions, options) {
    let coverage = 0;
    try {
      const today = parseCalendarDay(safeProp(options, 'today'), true);
      if (today !== null) {
        const todayIndex = today.year * 12 + today.month - 1;
        const firstIndex = todayIndex - COVERAGE_MONTHS;
        const seen = new Array(COVERAGE_MONTHS).fill(false);
        const rows = coverageRows(transactions);
        const length = Math.min(plainLength(rows), MAX_ROWS_INSPECTED);
        for (let position = 0; position < length; position += 1) {
          const row = safeProp(rows, position);
          if (!isCoverageRow(row)) continue;
          const rawType = safeProp(row, 'type');
          if (typeof rawType !== 'string') continue;
          const type = rawType.trim().toLowerCase();
          if (type !== 'income' && type !== 'expense') continue;
          if (!isPositiveAmount(safeProp(row, 'amount'))) continue;
          const day = parseCalendarDay(safeProp(row, 'date'), false);
          if (day === null) continue;
          const index = day.year * 12 + day.month - 1;
          if (index < firstIndex || index >= todayIndex) continue;
          const bucket = index - firstIndex;
          if (seen[bucket]) continue;
          seen[bucket] = true;
          coverage += 1;
          if (coverage === COVERAGE_MONTHS) break;
        }
      }
    } catch (error) {
      coverage = 0;
    }
    return Object.freeze({ coverage, complete: coverage === COVERAGE_MONTHS });
  }

  function safeHref(href) {
    return SAFE_HREFS.has(href) ? href : FALLBACK_HREF;
  }

  function card(id, title, detail, href, cta, why) {
    return Object.freeze({
      id,
      title,
      detail,
      href: safeHref(href),
      cta,
      why
    });
  }

  function backupCard(stale) {
    return card(
      'verifyBackup',
      stale ? 'Refresh your encrypted backup' : 'Make an encrypted backup',
      stale
        ? 'Your last encrypted backup on this device is more than 30 days old.'
        : 'Your records live only on this device. Download an encrypted backup and check that it opens.',
      '#backupCheckSection',
      'Verify backup',
      'Shown until an encrypted backup is downloaded on this device, then again 30 days later. The check runs locally and imports nothing.'
    );
  }

  const BACKUP_FRESH_DAYS = 30;

  function dayNumber(text) {
    const m = ISO_DAY.exec(typeof text === 'string' ? text : '');
    if (!m) return null;
    const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isFinite(ms) ? Math.floor(ms / 86400000) : null;
  }

  // 'none' (never), 'stale' (> 30 days) or 'fresh'. Uses only the injected
  // backup date and `options.today`; no clock read.
  function backupState(lastBackup, today) {
    const last = dayNumber(lastBackup);
    if (last === null) return 'none';
    const now = dayNumber(today);
    if (now === null) return 'stale';
    return now - last > BACKUP_FRESH_DAYS ? 'stale' : 'fresh';
  }

  // Selection is a pure function of the injected data plus `options.today`.
  function select(input, options) {
    const accountCount = plainLength(safeProp(input, 'accounts'));
    const hasRows = hasTransaction(input);
    const cashflow = safeProp(input, 'cashflow');
    const coverage = normalizedCoverage(cashflow);
    const complete = safeProp(cashflow, 'complete') === true;
    const cards = [];

    if (accountCount === 0) {
      cards.push(card(
        'firstAccount',
        'Add your first account',
        'Add accounts on this device to see your net worth here.',
        '#accountsSection',
        'Add account',
        'Balances you enter stay on this device and feed your net worth.'
      ));
    } else if (!hasRows) {
      cards.push(card(
        'firstTransaction',
        'Record a transaction',
        'Record income or expenses on this device so local cash-flow views can build.',
        '#transactionsSection',
        'Record transaction',
        'Recorded entries are used only to build local cash-flow views on this device.'
      ));
    } else {
      const why = 'This card uses counts only. It shows no advice, benchmark, names, notes or amounts (on this device).';
      if (complete) {
        cards.push(card(
          'cashflow',
          'Review cash-flow health',
          'Three complete months of recorded data are available locally.',
          '#cashflowHealthSection',
          'Review locally',
          why
        ));
      } else {
        cards.push(card(
          'cashflow',
          'Keep recording cash-flow history',
          'Building history — ' + coverage + ' of 3 complete months.',
          '#cashflowHealthSection',
          'Review locally',
          why
        ));
      }
    }

    const backup = backupState(safeProp(input, 'lastBackup'), safeProp(options, 'today'));
    if (backup !== 'fresh') cards.push(backupCard(backup === 'stale'));
    return Object.freeze(cards);
  }

  window.VMOverviewNext = Object.freeze({ select, SAFE_HREFS, cashflowCoverage, backupState });
})();
