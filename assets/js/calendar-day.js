// calendar-day.js — the single pure boundary for record dates.
// Accepts strict YYYY-MM-DD values and those carrying a T/space suffix, and
// returns the canonical first ten characters. Calendar validation is integer
// arithmetic only: no clock, time-zone conversion, DOM or storage is involved.

(function () {
  'use strict';

  const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s][\s\S]*)?$/;

  function daysInMonth(year, month) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return lengths[month - 1] || 0;
  }

  function day(value) {
    if (typeof value !== 'string') return '';
    const match = ISO_DAY.exec(value);
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const dayOfMonth = Number(match[3]);
    if (month < 1 || month > 12) return '';
    if (dayOfMonth < 1 || dayOfMonth > daysInMonth(year, month)) return '';
    return value.slice(0, 10);
  }

  window.VMCalendarDay = Object.freeze({ day });
})();
