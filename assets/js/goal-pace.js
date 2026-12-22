// goal-pace.js — pure, on-device goal pacing and emergency-fund runway math.
// All compounding comes from VMFinance; this module only sanitises injected
// records, counts calendar months from ISO strings and labels the result.
// No DOM, storage, network, timers or clock reads. Inputs are never mutated.

(function () {
  'use strict';

  // Only the injected reference day is strict; record dates use the shared
  // canonical-day helper below.
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const DEFAULT_RATE = 8;
  const DEFAULT_TARGET_MONTHS = 6;

  function asObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  // Numeric strings are accepted because calculator forms produce them. Nulls,
  // blanks, booleans, objects and non-finite values are treated as missing.
  function finiteNumber(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function money(value) {
    const n = finiteNumber(value);
    return n === null ? 0 : Math.max(0, n);
  }

  function rate(value, fallback) {
    const n = finiteNumber(value);
    return n !== null && n >= 0 ? n : fallback;
  }

  function round(value, places) {
    const factor = Math.pow(10, places);
    const n = finiteNumber(value);
    if (n === null) return 0;
    const result = Math.round(n * factor) / factor;
    return result === 0 ? 0 : result;
  }

  function round2(value) {
    return round(value, 2);
  }

  function round1(value) {
    return round(value, 1);
  }

  function safeName(value) {
    return String(value || 'Goal').slice(0, 80);
  }

  function safeKind(value) {
    if (value === 'target' || value === 'savings') return value;
    if (typeof value === 'string' && value) return value.slice(0, 80);
    return 'other';
  }

  function isFire(value) {
    return typeof value === 'string' && value.toLowerCase() === 'fire';
  }

  // One shared date boundary: a missing helper fails closed, never throws.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  function daysInMonth(year, month) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return lengths[month - 1];
  }

  // Canonical days are parsed as plain integers; no clock or zone conversion
  // can shift a calendar day. Invalid month/day combinations are rejected.
  function parseIso(value) {
    const text = calendarDay(value);
    if (!text) return null;
    const year = parseInt(text.slice(0, 4), 10);
    const month = parseInt(text.slice(5, 7), 10);
    const day = parseInt(text.slice(8, 10), 10);
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
    return { year, month, day };
  }

  function monthsBetween(target, today) {
    if (!target || !today) return null;
    let months = (target.year - today.year) * 12 + (target.month - today.month);
    if (target.day < today.day) months -= 1;
    return Math.max(0, months);
  }

  function goalMonths(source, today) {
    const fromDate = monthsBetween(parseIso(source.targetDate), parseIso(today));
    if (fromDate !== null) return fromDate;
    const months = finiteNumber(source.months);
    return months !== null && months >= 0 ? Math.floor(months) : 0;
  }

  function statusFor(target, saved, months, projectedValue, monthly) {
    if (saved >= target && target > 0) return 'met';
    if (target <= 0) return 'no-target';
    if (target > saved && months <= 0) return 'overdue';
    if (projectedValue >= target) return 'on-track';
    if (monthly <= 0 && projectedValue < target) return 'no-plan';
    return 'behind';
  }

  function goals(list, options) {
    const opts = asObject(options);
    // The injected reference day stays strict: stamped values must not relax
    // the caller's today contract even though record dates accept stamps.
    const today = typeof opts.today === 'string' && ISO_DATE.test(opts.today) ? opts.today : '';
    const fallbackRate = rate(opts.annualRate, DEFAULT_RATE);
    if (!Array.isArray(list)) return [];

    return list.reduce(function (rows, entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return rows;
      const source = asObject(entry);
      if (isFire(source.kind)) return rows;

      const target = money(source.targetAmount);
      const saved = money(source.saved != null ? source.saved : source.corpus);
      const monthly = money(source.monthlyContribution != null
        ? source.monthlyContribution : source.monthlySip);
      const annualRate = rate(source.annualRate, fallbackRate);
      const months = goalMonths(source, today);
      // Keep the output contract canonical: a stamped record date must yield
      // the same calendar day that the pacing arithmetic used.
      const targetDate = parseIso(source.targetDate) ? calendarDay(source.targetDate) : null;

      let required;
      if (target <= saved) {
        required = { monthlySip: 0, achievable: true };
      } else if (months <= 0) {
        required = {
          monthlySip: 0,
          achievable: false,
          reason: 'lump-sum-required',
          lumpSumRequired: target - saved
        };
      } else {
        required = window.VMFinance.sipRequired({
          target, corpus: saved, months, annualRate
        });
      }

      const projection = window.VMFinance.sipFV({
        corpus: saved, monthlySip: monthly, months, annualRate
      });
      const projectedValue = projection.futureValue;
      const lumpSumRequired = required.achievable === false &&
        required.reason === 'lump-sum-required'
        ? (required.lumpSumRequired || 0)
        : 0;

      rows.push({
        name: safeName(source.name),
        kind: safeKind(source.kind),
        target,
        saved,
        months,
        monthly,
        annualRate,
        requiredMonthlySip: required.monthlySip || 0,
        projectedValue,
        delta: round2(target - projectedValue),
        status: statusFor(target, saved, months, projectedValue, monthly),
        targetDate,
        lumpSumRequired
      });
      return rows;
    }, []);
  }

  function runway(input) {
    const source = asObject(input);
    const monthlyOutflow = money(source.monthlyOutflow);
    const requestedMonths = finiteNumber(source.targetMonths);
    const targetMonths = requestedMonths === null
      ? DEFAULT_TARGET_MONTHS
      : Math.min(60, Math.max(1, Math.floor(requestedMonths)));

    let liquidBalance = 0;
    let cashAccountCount = 0;
    const accounts = Array.isArray(source.accounts) ? source.accounts : [];
    accounts.forEach(function (entry) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      const type = String(entry.type == null ? '' : entry.type).toLowerCase();
      if (type !== 'bank' && type !== 'cash') return;
      const balance = finiteNumber(entry.balance);
      if (balance === null || balance <= 0) return;
      liquidBalance += balance;
      cashAccountCount += 1;
    });

    const liquid = round2(liquidBalance);
    const targetBalance = round2(monthlyOutflow * targetMonths);
    const gap = round2(Math.max(0, targetBalance - liquid));
    const monthsCovered = monthlyOutflow > 0 ? round1(liquid / monthlyOutflow) : null;
    // Compare raw balances, not the rounded display value: ₹119999 against a
    // ₹120000 target still has a ₹1 gap even though monthsCovered displays 6.
    const covered = monthlyOutflow > 0 && liquid >= targetBalance;
    let status;
    if (monthlyOutflow <= 0) status = 'needs-outflow';
    else if (covered) status = 'covered';
    else if (monthsCovered > 0) status = 'partial';
    else status = 'none';

    return {
      liquidBalance: liquid,
      monthlyOutflow,
      targetMonths,
      targetBalance,
      monthsCovered,
      gap,
      status,
      cashAccountCount
    };
  }

  function plan(input) {
    const source = asObject(input);
    const effectiveRate = rate(source.annualRate, DEFAULT_RATE);
    const notes = [
      'Assumes a constant ' + effectiveRate + '% annual return for goals without a saved rate. Returns are not guaranteed.',
      'Runway counts bank and cash account balances only. Investments, loans and credit cards are excluded.',
      'Monthly outflow starts from saved expenses plus saved loan EMIs; editing it here is a local what-if and is not saved.',
      'Planning estimate based on your saved data.'
    ];
    return {
      goals: goals(source.goals, { today: source.today, annualRate: source.annualRate }),
      runway: runway({
        accounts: source.accounts,
        monthlyOutflow: source.monthlyOutflow,
        targetMonths: source.targetMonths
      }),
      notes
    };
  }

  const API = { goals, runway, plan };
  window.VMPace = API;
})();
