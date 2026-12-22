// net-worth-trajectory.js — pure, on-device net-worth history trajectory.
// Every value comes from injected records plus an explicit YYYY-MM window end:
// no DOM, storage, network, timers or clock reads. Inputs are never mutated.

(function () {
  'use strict';

  const MONTH_RE = /^(\d{4})-(\d{2})$/;
  const LIABILITY_TYPES = ['credit', 'loan'];
  const ONE_SNAPSHOT_MESSAGE = 'History starts this month; snapshots save going forward.';
  const TRACKING_MESSAGE =
    'Snapshot months are saved; other months carry the last saved value, and this month is live.';
  const INVALID_MONTH_MESSAGE = 'A valid YYYY-MM current month is required.';

  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function asObject(value) {
    return isRecord(value) ? value : {};
  }

  // Numeric strings are accepted because stored records can carry form text.
  // Blanks, booleans, arrays, objects and non-finite values are missing.
  function finiteNumber(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function round2(value) {
    const n = finiteNumber(value);
    if (n === null) return 0;
    const scaled = n * 100;
    // Keep even hostile magnitudes finite; normal money values round exactly.
    const rounded = Number.isFinite(scaled) ? Math.round(scaled) / 100 : n;
    return rounded === 0 ? 0 : rounded;
  }

  // Calendar keys are parsed as plain integers, so no zone or local-time rule
  // can shift a month. The index also makes ordering and rollovers exact.
  function parseMonth(value) {
    if (typeof value !== 'string') return null;
    const match = MONTH_RE.exec(value);
    if (!match) return null;
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    if (year < 1 || year > 9999 || month < 1 || month > 12) return null;
    return { text: value, index: year * 12 + (month - 1) };
  }

  function formatMonth(index) {
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    return String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0');
  }

  function windowMonths(horizon, endIndex) {
    const months = [];
    for (let offset = horizon - 1; offset >= 0; offset -= 1) {
      months.push(formatMonth(endIndex - offset));
    }
    return months;
  }

  function netWorth(accounts) {
    let assets = 0;
    let liabilities = 0;
    const rows = Array.isArray(accounts) ? accounts : [];
    rows.forEach(function (row) {
      if (!isRecord(row)) return;
      const balance = finiteNumber(row.balance);
      if (balance === null) return;
      const type = typeof row.type === 'string' ? row.type.toLowerCase() : '';
      if (LIABILITY_TYPES.indexOf(type) > -1) liabilities += Math.abs(balance);
      else assets += balance;
    });
    return round2(assets - liabilities);
  }

  // First valid record for a month wins. A record is valid only when both its
  // month key and its value survive sanitising.
  function savedHistory(history) {
    const seen = Object.create(null);
    const entries = [];
    const rows = Array.isArray(history) ? history : [];
    rows.forEach(function (row) {
      if (!isRecord(row)) return;
      const month = parseMonth(row.month);
      if (!month || seen[month.text]) return;
      const value = finiteNumber(row.value);
      if (value === null) return;
      seen[month.text] = true;
      entries.push({ month: month.text, index: month.index, value: round2(value) });
    });
    entries.sort(function (a, b) { return a.index - b.index; });
    return entries;
  }

  function carryBefore(entries, firstIndex) {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].index <= firstIndex) return entries[i].value;
    }
    return null;
  }

  function flowTotals(transactions, months) {
    const inWindow = Object.create(null);
    months.forEach(function (month) { inWindow[month] = true; });
    let total = 0;
    let found = false;
    const rows = Array.isArray(transactions) ? transactions : [];
    rows.forEach(function (row) {
      if (!isRecord(row)) return;
      if (row.type !== 'income' && row.type !== 'expense') return;
      if (typeof row.date !== 'string') return;
      const month = parseMonth(row.date.slice(0, 7));
      if (!month || !inWindow[month.text]) return;
      const amount = finiteNumber(row.amount);
      if (amount === null) return;
      found = true;
      total += row.type === 'income' ? amount : -amount;
    });
    return { total: round2(total), found: found };
  }

  function zeroChange() {
    return { netWorth: 0, recordedCashFlow: 0, other: 0, hasRecordedFlow: false };
  }

  function result(horizon, months, points, partial, state, change, message) {
    return {
      horizon,
      months,
      points,
      partial,
      state,
      start: points.length ? points[0] : null,
      end: points.length ? points[points.length - 1] : null,
      change,
      message
    };
  }

  function build(input, currentMonth) {
    const source = asObject(input);
    const current = parseMonth(currentMonth);
    if (!current) {
      return result(6, [], [], true, 'one-snapshot', zeroChange(), INVALID_MONTH_MESSAGE);
    }

    const requested = finiteNumber(source.horizon);
    const horizon = requested === 24 ? 24 : 6;
    // Callers may pass the full live net worth (accounts, investments and
    // loans); without it the accounts-only figure is used.
    const liveOverride = finiteNumber(source.liveValue);
    const live = liveOverride === null ? netWorth(source.accounts) : round2(liveOverride);
    const livePoint = function (month, recorded) {
      return {
        month,
        value: live,
        estimated: false,
        live: true,
        recorded: Boolean(recorded)
      };
    };

    const entries = savedHistory(source.history);
    // Two saved months cannot anchor a trajectory when both are still in the
    // future; there is no real value at or before the live month to carry.
    const hasPastSnapshot = entries.some(function (entry) {
      return entry.index <= current.index;
    });
    if (entries.length < 2 || !hasPastSnapshot) {
      const points = [livePoint(current.text, entries.some(function (entry) {
        return entry.month === current.text;
      }))];
      return result(horizon, [current.text], points, true, 'one-snapshot',
        zeroChange(), ONE_SNAPSHOT_MESSAGE);
    }

    const months = windowMonths(horizon, current.index);
    const savedByMonth = Object.create(null);
    entries.forEach(function (entry) { savedByMonth[entry.month] = entry.value; });
    let carry = carryBefore(entries, current.index - (horizon - 1));
    const points = months.map(function (month) {
      if (Object.prototype.hasOwnProperty.call(savedByMonth, month)) {
        carry = savedByMonth[month];
        return {
          month,
          value: carry,
          estimated: false,
          live: false,
          recorded: true
        };
      }
      if (carry === null) return null;
      return {
        month,
        value: carry,
        estimated: true,
        live: false,
        recorded: false
      };
    }).filter(Boolean);

    const currentIndex = points.findIndex(function (point) { return point.month === current.text; });
    const currentPoint = livePoint(current.text, Object.prototype.hasOwnProperty.call(savedByMonth, current.text));
    if (currentIndex >= 0) points[currentIndex] = currentPoint;
    else points.push(currentPoint);

    const flow = flowTotals(source.transactions, months);
    const netWorthChange = points.length > 1
      ? round2(points[points.length - 1].value - points[0].value)
      : 0;
    const change = {
      netWorth: netWorthChange,
      recordedCashFlow: flow.total,
      other: round2(netWorthChange - flow.total),
      hasRecordedFlow: flow.found
    };

    return result(horizon, months, points, false, 'tracking', change, TRACKING_MESSAGE);
  }

  const API = Object.freeze({ build });
  window.VMNetWorthTrajectory = API;
})();
