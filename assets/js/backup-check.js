// backup-check.js — pure, on-device backup readiness summarizer.
// Callers inject one decoded plaintext backup; the module never reads a clock,
// DOM, storage, network, timers or console. Findings carry only fixed reasons
// and counts — never notes, names, ids, amounts, dates, filenames or secrets.

(function () {
  'use strict';

  const STORES = [
    'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns', 'sips',
    'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules', 'reports'
  ];
  const MAX_LENGTH = 100000;
  const DENSE_AT = 1000;
  const MAX_FINDINGS = 5;
  const INVALID = 'Invalid backup payload.';
  const UNSUPPORTED = 'Unsupported backup schemaVersion.';
  const EMPTY_MESSAGE = 'Backup structure checked locally. No records were imported.';
  const SINGLE_MESSAGE = 'Backup structure checked locally with 1 review prompt. No records were imported.';
  const MULTI_PREFIX = 'Backup structure checked locally with ';
  const MULTI_SUFFIX = ' review prompts. No records were imported.';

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

  // Only own fields belong to the payload; a prototype cannot supply a store.
  function hasOwn(obj, key) {
    try {
      return Object.prototype.hasOwnProperty.call(obj, key);
    } catch (error) {
      return false;
    }
  }

  function storeLength(payload, key) {
    if (!hasOwn(payload, key)) return null;
    const value = safeProp(payload, key);
    if (value === null || value === undefined) return null;
    if (!Array.isArray(value)) throw new Error(INVALID);
    const length = safeProp(value, 'length');
    if (!Number.isInteger(length) || length < 0 || length > MAX_LENGTH) {
      throw new Error(INVALID);
    }
    return length;
  }

  function summarize(payload) {
    if (!isRecord(payload)) throw new Error(INVALID);
    if (!hasOwn(payload, 'schemaVersion') || safeProp(payload, 'schemaVersion') !== 2) {
      throw new Error(UNSUPPORTED);
    }

    const stores = {};
    let checked = 0;
    let missing = 0;
    let empty = 0;
    let dense = 0;

    STORES.forEach(function (key) {
      const length = storeLength(payload, key);
      if (length === null) {
        stores[key] = 0;
        missing += 1;
        empty += 1;
        return;
      }
      stores[key] = length;
      checked += length;
      if (length === 0) empty += 1;
      if (length >= DENSE_AT) dense += 1;
    });

    // Fixed oldest→newest priority order. Only aggregate counts are emitted.
    const candidates = [];
    if (missing > 0) {
      candidates.push({
        key: 'missing-stores',
        reason: 'Stores missing from this backup',
        count: missing
      });
    }
    if (empty > 0) {
      candidates.push({
        key: 'empty-stores',
        reason: 'Stores with no records',
        count: empty
      });
    }
    if (dense > 0) {
      candidates.push({
        key: 'dense-stores',
        reason: 'Stores with 1,000 or more records',
        count: dense
      });
    }

    const truncated = candidates.length > MAX_FINDINGS;
    const findings = candidates.slice(0, MAX_FINDINGS);
    const total = findings.length;
    const message = total === 0
      ? EMPTY_MESSAGE
      : total === 1
        ? SINGLE_MESSAGE
        : MULTI_PREFIX + total + MULTI_SUFFIX;

    return {
      schemaVersion: 2,
      stores: stores,
      checked: checked,
      findings: findings,
      truncated: truncated,
      message: message
    };
  }

  window.VMBackupCheck = Object.freeze({ summarize: summarize });
}());
