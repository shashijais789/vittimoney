// tx-writer.js — the one write path for recording transactions.
// Every save moves the account balance first and reverses it if the record
// write fails, so a balance never silently drifts from its transactions.
// Uses only DataProvider (encrypted, on-device). Exposes window.VMTxWriter.

(function () {
  'use strict';

  const CATEGORY_KEYS = new Set(['salary', 'food', 'transport', 'shopping', 'bills', 'health', 'entertainment', 'other']);
  const MAX_NOTE = 500;

  function balanceDelta(type, amount) {
    return type === 'income' ? amount : -amount;
  }

  function round(n) { return Math.round(n * 100) / 100; }

  function validDay(value) {
    if (window.VMCalendarDay) return window.VMCalendarDay.day(value) !== '';
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
  }

  async function accountMap() {
    const list = await DataProvider.listAccounts();
    return new Map(list.map((a) => [a.id, a]));
  }

  async function adjust(map, accountId, delta) {
    if (!delta) return;
    const acc = map.get(accountId);
    if (!acc) throw new Error('Account not found for balance update.');
    acc.balance = round((Number(acc.balance) || 0) + delta);
    await DataProvider.saveAccount(acc);
  }

  // Shape a draft into a storable record, or explain why it cannot be one.
  function normalize(draft, map) {
    const d = draft && typeof draft === 'object' ? draft : {};
    const type = d.type === 'income' ? 'income' : 'expense';
    const amount = round(Number(d.amount));
    if (!Number.isFinite(amount) || amount <= 0) return { error: 'Enter an amount greater than zero.' };
    if (!d.accountId || !map.has(d.accountId)) return { error: 'Choose an account for this transaction.' };
    if (!validDay(d.date)) return { error: 'Choose a valid date.' };
    const category = CATEGORY_KEYS.has(d.category) ? d.category : 'other';
    const note = String(d.note || '').trim().slice(0, MAX_NOTE);
    const record = { type, amount, accountId: d.accountId, date: d.date, category, note };
    if (d.goalId) record.goalId = d.goalId;
    return { record };
  }

  function announce() {
    ['vm:external-change', 'vm:records-changed'].forEach((name) => {
      document.dispatchEvent(new Event(name));
    });
  }

  // Save one record. `previous` is the stored version when editing, so the
  // old balance effect is reversed before the new one is applied.
  async function save(record, previous, options) {
    const map = await accountMap();
    const next = balanceDelta(record.type, record.amount);
    const old = previous ? balanceDelta(previous.type, previous.amount || 0) : 0;
    if (previous) {
      if (previous.accountId === record.accountId) await adjust(map, record.accountId, next - old);
      else {
        await adjust(map, previous.accountId, -old);
        await adjust(map, record.accountId, next);
      }
    } else {
      await adjust(map, record.accountId, next);
    }
    try {
      const saved = await DataProvider.saveTransaction(record);
      if (!options || options.announce !== false) announce();
      return saved;
    } catch (saveErr) {
      if (previous) {
        if (previous.accountId === record.accountId) await adjust(map, record.accountId, old - next);
        else {
          await adjust(map, record.accountId, -next);
          await adjust(map, previous.accountId, old);
        }
      } else {
        await adjust(map, record.accountId, -next);
      }
      throw saveErr;
    }
  }

  // Record several new drafts in order. A failed draft never stops the rest;
  // the result says exactly which were saved.
  async function recordMany(drafts) {
    const list = Array.isArray(drafts) ? drafts : [];
    const result = { saved: 0, failed: [], records: [] };
    if (!list.length) return result;
    const map = await accountMap();
    for (let i = 0; i < list.length; i += 1) {
      const shaped = normalize(list[i], map);
      if (shaped.error) { result.failed.push({ index: i, error: shaped.error }); continue; }
      const rec = shaped.record;
      const delta = balanceDelta(rec.type, rec.amount);
      try {
        await adjust(map, rec.accountId, delta);
        try {
          const stored = await DataProvider.saveTransaction(rec);
          result.saved += 1;
          result.records.push(stored || rec);
        } catch (saveErr) {
          await adjust(map, rec.accountId, -delta);
          throw saveErr;
        }
      } catch (e) {
        result.failed.push({ index: i, error: (e && e.message) || 'Could not save.' });
      }
    }
    if (result.saved) announce();
    return result;
  }

  // Undo of just-recorded transactions: reverse each balance effect, then
  // delete the record; a failed delete puts the balance back.
  async function undo(records) {
    const list = (Array.isArray(records) ? records : []).filter((r) => r && r.id);
    const result = { removed: 0, failed: 0 };
    if (!list.length) return result;
    const map = await accountMap();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const rec = list[i];
      const delta = balanceDelta(rec.type, Number(rec.amount) || 0);
      try {
        await adjust(map, rec.accountId, -delta);
        try {
          await DataProvider.deleteTransaction(rec.id);
          result.removed += 1;
        } catch (delErr) {
          await adjust(map, rec.accountId, delta);
          throw delErr;
        }
      } catch (e) {
        result.failed += 1;
      }
    }
    if (result.removed) announce();
    return result;
  }

  window.VMTxWriter = Object.freeze({ save, recordMany, undo, normalize, balanceDelta });
})();
