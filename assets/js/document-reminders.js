// document-reminders.js — pure, on-device document vault reminders.
// Callers inject `today`; the module never reads a clock, DOM, storage, network,
// timers or console. Output contains no advice words, no note field, and no
// source-field dump beyond the allowlisted sanitized fields.

(function () {
  'use strict';

  const REQUIRED_TODAY = 'requires options.today as a valid YYYY-MM-DD string.';
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  const LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const DOC_TYPES = ['identity', 'insurance', 'investment', 'property', 'legal', 'health', 'other'];
  const REMIND_DAYS = [7, 30, 60, 90];
  const MAX_ITEMS = 100;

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

  function parseDay(value) {
    if (typeof value !== 'string' || !ISO_DAY.test(value)) return null;
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(5, 7));
    const day = Number(value.slice(8, 10));
    if (month < 1 || month > 12) return null;
    if (day < 1 || day > monthLength(year, month)) return null;
    return { year, month, day };
  }

  function isValidDay(value) {
    return parseDay(value) !== null;
  }

  // O(1) civil day ordinal (Howard Hinnant algorithm), no Date.
  function daysFromCivil(y, m, d) {
    y = m <= 2 ? y - 1 : y;
    const era = y >= 0 ? Math.floor(y / 400) : Math.floor((y - 399) / 400);
    const yoe = y - era * 400;
    const mp = m > 2 ? m - 3 : m + 9;
    const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }

  function daysBetween(start, end) {
    const s = parseDay(start);
    const e = parseDay(end);
    if (!s || !e) return null;
    const ds = daysFromCivil(s.year, s.month, s.day);
    const de = daysFromCivil(e.year, e.month, e.day);
    return de - ds;
  }

  function trimmed(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function clipped(value, max) {
    const s = trimmed(value);
    if (s.length <= max) return s;
    return s.slice(0, max);
  }

  function statusLabel(status, daysUntil, remindDays) {
    if (status === 'expired') {
      const n = daysUntil === null ? 0 : Math.abs(daysUntil);
      return 'Expired ' + n + ' day' + (n === 1 ? '' : 's') + ' ago';
    }
    if (status === 'today') return 'Due today';
    if (status === 'soon') {
      const n = daysUntil === null ? 0 : daysUntil;
      return 'Due in ' + n + ' day' + (n === 1 ? '' : 's');
    }
    if (status === 'upcoming') {
      const n = daysUntil === null ? 0 : daysUntil;
      return 'Expires in ' + n + ' day' + (n === 1 ? '' : 's');
    }
    return 'No expiry date';
  }

  function summarize(records, options) {
    const opts = isRecord(options) ? options : {};
    const today = safeProp(opts, 'today');
    if (parseDay(today) === null) throw new Error(REQUIRED_TODAY);

    const list = Array.isArray(records) ? records : [];
    const items = [];
    const summary = { total: 0, expired: 0, today: 0, soon: 0, upcoming: 0, noExpiry: 0 };

    for (let i = 0; i < list.length; i += 1) {
      const row = list[i];
      if (!isRecord(row)) continue;
      const kind = safeProp(row, 'kind');
      if (kind !== 'vault') continue;
      const id = safeProp(row, 'id');
      if (typeof id !== 'string' || id.trim() === '') continue;

      const title = clipped(safeProp(row, 'title'), 120);
      if (!title) continue;

      const docTypeRaw = safeProp(row, 'docType');
      const docType = DOC_TYPES.indexOf(docTypeRaw) >= 0 ? docTypeRaw : 'other';

      const reference = clipped(safeProp(row, 'reference'), 80);

      const expiryRaw = safeProp(row, 'expiryDate');
      const expiryDate = (typeof expiryRaw === 'string' && expiryRaw.trim() !== '')
        ? (parseDay(expiryRaw.trim()) ? expiryRaw.trim() : '')
        : '';

      let remindDays = 30;
      const rdRaw = safeProp(row, 'remindDays');
      const rdNum = Number(rdRaw);
      if (REMIND_DAYS.indexOf(rdNum) >= 0) remindDays = rdNum;
      else remindDays = 30;

      let status = 'none';
      let daysUntil = null;
      if (expiryDate) {
        const diff = daysBetween(today, expiryDate);
        if (diff === null) {
          status = 'none';
          daysUntil = null;
        } else {
          daysUntil = diff;
          if (diff < 0) status = 'expired';
          else if (diff === 0) status = 'today';
          else if (diff >= 1 && diff <= remindDays) status = 'soon';
          else status = 'upcoming';
        }
      } else {
        status = 'none';
        daysUntil = null;
      }

      const label = statusLabel(status, daysUntil, remindDays);

      const item = {
        id: id.trim(),
        title: title,
        docType: docType,
        reference: reference,
        expiryDate: expiryDate,
        daysUntil: daysUntil,
        status: status,
        label: label
      };

      items.push(item);
      summary.total += 1;
      if (status === 'expired') summary.expired += 1;
      else if (status === 'today') summary.today += 1;
      else if (status === 'soon') summary.soon += 1;
      else if (status === 'upcoming') summary.upcoming += 1;
      else summary.noExpiry += 1;
    }

    items.sort(function (a, b) {
      const order = { expired: 0, today: 1, soon: 2, upcoming: 3, none: 4 };
      const oa = order[a.status] !== undefined ? order[a.status] : 4;
      const ob = order[b.status] !== undefined ? order[b.status] : 4;
      if (oa !== ob) return oa - ob;
      if (a.status === 'expired') return (a.daysUntil || 0) - (b.daysUntil || 0);
      if (a.status === 'upcoming' || a.status === 'soon') return (a.daysUntil || 0) - (b.daysUntil || 0);
      const ta = (a.title || '').toLowerCase();
      const tb = (b.title || '').toLowerCase();
      if (ta < tb) return -1;
      if (ta > tb) return 1;
      return (a.id || '').localeCompare(b.id || '');
    });

    const capped = items.slice(0, MAX_ITEMS);

    return { summary: summary, items: capped };
  }

  const api = { isValidDay: isValidDay, summarize: summarize };
  if (typeof window !== 'undefined') {
    window.VMDocumentReminders = api;
  }
})();
