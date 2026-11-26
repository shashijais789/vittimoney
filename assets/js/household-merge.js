// household-merge.js — pure in-memory merge of two household data exports.
// Only safe, non-identifying fields survive normalisation. No DOM, storage,
// network, timers, crypto or clock reads; all results come from the two
// injected payloads (plus explicit options). Mirrors assets/js/category-rules.js.

(function () {
  'use strict';

  const COLLECTIONS = Object.freeze(['accounts', 'transactions', 'loans', 'goals', 'holdings']);
  const DIGEST_KINDS = Object.freeze({
    accounts: 'account',
    transactions: 'tx',
    loans: 'loan',
    goals: 'goal',
    holdings: 'holding'
  });
  const LABEL_LIMIT = 40;

  // Safe output fields, plus harmless aliases seen in the existing app stores.
  // Identity, names, notes, narration, descriptions and file names are never in
  // these sets, so they cannot leak into a merged record.
  const SAFE_KEYS = Object.freeze({
    account: new Set(['type', 'accountType', 'balance', 'currentBalance']),
    transaction: new Set([
      'date', 'txnDate', 'txDate', 'transactionDate', 'amount', 'type', 'category'
    ]),
    loan: new Set([
      'principal', 'loanAmount', 'amount', 'outstanding', 'remaining', 'balance',
      'outstandingAmount', 'annualRate', 'rate', 'interestRate', 'monthsRemaining',
      'months', 'tenureMonths', 'monthlyEmi', 'emi'
    ]),
    goal: new Set(['target', 'targetAmount', 'current', 'saved', 'corpus', 'targetDate', 'date']),
    holding: new Set([
      'type', 'value', 'currentValue', 'units', 'quantity', 'invested', 'cost'
    ])
  });
  // Used transiently to place a transaction on an account ordinal, then dropped.
  const TRANSIENT_KEYS = Object.freeze({
    transaction: new Set(['accountId', 'accountOrdinal', 'account'])
  });
  const EMPTY_KEYS = new Set();

  const WARNING_TEMPLATES = Object.freeze({
    discard: ['Ignored {n} non-allow-listed field.', 'Ignored {n} non-allow-listed fields.'],
    collection: ['Ignored {n} malformed collection.', 'Ignored {n} malformed collections.'],
    accountRow: ['Ignored {n} malformed account row.', 'Ignored {n} malformed account rows.'],
    transactionRow: ['Ignored {n} malformed transaction row.', 'Ignored {n} malformed transaction rows.'],
    loanRow: ['Ignored {n} malformed loan row.', 'Ignored {n} malformed loan rows.'],
    goalRow: ['Ignored {n} malformed goal row.', 'Ignored {n} malformed goal rows.'],
    holdingRow: ['Ignored {n} malformed holding row.', 'Ignored {n} malformed holding rows.'],
    date: ['Ignored {n} invalid date.', 'Ignored {n} invalid dates.']
  });

  const BANK_CASH_WORDS = Object.freeze([
    'bank', 'cash', 'wallet', 'upi', 'savings', 'checking', 'current'
  ]);

  // Ordinals are metadata about an input transaction, never an output field.
  // A WeakMap keeps them off the safe records while staying garbage-collectable.
  const ORDINALS = new WeakMap();

  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function bump(counts, code) {
    counts[code] = (counts[code] || 0) + 1;
  }

  function warningsFrom(counts) {
    return Object.keys(counts).sort().map(function (code) {
      const count = counts[code];
      const templates = WARNING_TEMPLATES[code] || ['Ignored {n} issue.', 'Ignored {n} issues.'];
      return templates[count === 1 ? 0 : 1].replace('{n}', String(count));
    });
  }

  function addCounts(target, source) {
    Object.keys(source).forEach(function (code) {
      target[code] = (target[code] || 0) + source[code];
    });
    return target;
  }

  function countDiscarded(kind, row, counts) {
    const safe = SAFE_KEYS[kind] || EMPTY_KEYS;
    const transient = TRANSIENT_KEYS[kind] || EMPTY_KEYS;
    Object.keys(row).forEach(function (key) {
      if (!safe.has(key) && !transient.has(key)) bump(counts, 'discard');
    });
  }

  // Money is a finite number or 0. Currency marks, separators and whitespace
  // are accepted in strings; nothing else is interpreted as a number.
  function money(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value !== 'string') return 0;
    const text = value.replace(/[₹,\s]/g, '');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return 0;
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function round2(value) {
    const rounded = Math.round((money(value) + Number.EPSILON) * 100) / 100;
    return Object.is(rounded, -0) ? 0 : rounded;
  }

  function fixed2(value) {
    return round2(value).toFixed(2);
  }

  // All displayed summary figures are rounded to whole rupees.
  function whole(value) {
    const rounded = Math.round(money(value));
    return Object.is(rounded, -0) ? 0 : rounded;
  }

  function safeLabel(value) {
    if (typeof value !== 'string') return '';
    return value.toLowerCase()
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/[^a-z0-9 &/_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, LABEL_LIMIT);
  }

  function firstOf(row, keys) {
    for (let i = 0; i < keys.length; i += 1) {
      const value = row[keys[i]];
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return undefined;
  }

  function validMonth(year, month) {
    return Number.isInteger(year) && year >= 1 && year <= 9999 &&
      Number.isInteger(month) && month >= 1 && month <= 12;
  }

  function daysInMonth(year, month) {
    if (!validMonth(year, month)) return 0;
    if (month === 2) {
      const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
      return leap ? 29 : 28;
    }
    return [4, 6, 9, 11].indexOf(month) > -1 ? 30 : 31;
  }

  // One shared date boundary: a missing helper fails closed, never throws.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  // Full dates are canonicalised by the shared pure helper; month-only values
  // keep their existing arithmetic validation.
  function safeDate(value) {
    if (typeof value !== 'string') return '';
    const text = value.trim();
    const canonical = calendarDay(text);
    if (canonical) return canonical;
    const match = /^(\d{4})-(\d{2})$/.exec(text);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      return validMonth(year, month) ? text : '';
    }
    return '';
  }

  function dateParts(value, monthEnd) {
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return null;
      const year = value.getUTCFullYear();
      const month = value.getUTCMonth() + 1;
      const day = value.getUTCDate();
      return validMonth(year, month) && day >= 1 && day <= daysInMonth(year, month)
        ? { y: year, m: month, d: day }
        : null;
    }
    const text = typeof value === 'string' ? value.trim() : String(value == null ? '' : value);
    const canonical = calendarDay(text);
    if (canonical) {
      return {
        y: Number(canonical.slice(0, 4)),
        m: Number(canonical.slice(5, 7)),
        d: Number(canonical.slice(8, 10))
      };
    }
    const match = /^(\d{4})-(\d{2})$/.exec(text);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      if (!validMonth(year, month)) return null;
      return { y: year, m: month, d: monthEnd ? daysInMonth(year, month) : 1 };
    }
    return null;
  }

  function shiftMonths(parts, delta) {
    const total = parts.y * 12 + (parts.m - 1) + delta;
    const year = Math.max(1, Math.floor(total / 12));
    const month = ((total % 12) + 12) % 12 + 1;
    return { y: year, m: month, d: Math.min(parts.d, daysInMonth(year, month)) };
  }

  function dateKey(parts) {
    return parts.y * 10000 + parts.m * 100 + parts.d;
  }

  function collectionOf(value, counts) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) {
      bump(counts, 'collection');
      return [];
    }
    return value;
  }

  function accountOrdinalOf(row, ordinals) {
    if (!isRecord(row)) return -1;
    const explicit = row.accountOrdinal;
    if (Number.isInteger(explicit) && explicit >= 0) return explicit;
    const candidates = [row.accountId, row.accountKey, row.account];
    for (let i = 0; i < candidates.length; i += 1) {
      const value = candidates[i];
      if (value === undefined || value === null) continue;
      const key = String(value);
      if (Object.prototype.hasOwnProperty.call(ordinals, key)) return ordinals[key];
    }
    return -1;
  }

  function normaliseAccount(row, counts) {
    if (!isRecord(row)) {
      bump(counts, 'accountRow');
      return null;
    }
    countDiscarded('account', row, counts);
    return {
      type: safeLabel(firstOf(row, ['type', 'accountType'])),
      balance: money(firstOf(row, ['balance', 'currentBalance']))
    };
  }

  function normaliseTransaction(row, counts, ordinals) {
    if (!isRecord(row)) {
      bump(counts, 'transactionRow');
      return null;
    }
    countDiscarded('transaction', row, counts);
    const rawDate = firstOf(row, ['date', 'txnDate', 'txDate', 'transactionDate']);
    const date = safeDate(rawDate);
    if (rawDate !== undefined && !date) bump(counts, 'date');
    const record = {
      date,
      amount: money(firstOf(row, ['amount'])),
      type: safeLabel(firstOf(row, ['type'])),
      category: safeLabel(firstOf(row, ['category']))
    };
    ORDINALS.set(record, accountOrdinalOf(row, ordinals));
    return record;
  }

  function normaliseLoan(row, counts) {
    if (!isRecord(row)) {
      bump(counts, 'loanRow');
      return null;
    }
    countDiscarded('loan', row, counts);
    const principal = money(firstOf(row, ['principal', 'loanAmount', 'amount']));
    const outstanding = firstOf(row, ['outstanding', 'remaining', 'balance', 'outstandingAmount']);
    return {
      principal,
      outstanding: outstanding === undefined ? principal : money(outstanding),
      annualRate: money(firstOf(row, ['annualRate', 'rate', 'interestRate'])),
      monthsRemaining: money(firstOf(row, ['monthsRemaining', 'months', 'tenureMonths'])),
      monthlyEmi: money(firstOf(row, ['monthlyEmi', 'emi']))
    };
  }

  function normaliseGoal(row, counts) {
    if (!isRecord(row)) {
      bump(counts, 'goalRow');
      return null;
    }
    countDiscarded('goal', row, counts);
    const rawDate = firstOf(row, ['targetDate', 'date']);
    const targetDate = safeDate(rawDate);
    if (rawDate !== undefined && !targetDate) bump(counts, 'date');
    return {
      target: money(firstOf(row, ['target', 'targetAmount'])),
      current: money(firstOf(row, ['current', 'saved', 'corpus'])),
      targetDate
    };
  }

  function normaliseHolding(row, counts) {
    if (!isRecord(row)) {
      bump(counts, 'holdingRow');
      return null;
    }
    countDiscarded('holding', row, counts);
    return {
      type: safeLabel(firstOf(row, ['type'])),
      value: money(firstOf(row, ['value', 'currentValue'])),
      units: money(firstOf(row, ['units', 'quantity'])),
      invested: money(firstOf(row, ['invested', 'cost']))
    };
  }

  // Internal form keeps warning counts so merge can total both profiles before
  // turning them into generic messages.
  function normaliseInternal(payload) {
    const source = isRecord(payload) ? payload : {};
    const counts = Object.create(null);
    Object.keys(source).forEach(function (key) {
      if (COLLECTIONS.indexOf(key) === -1) bump(counts, 'discard');
    });

    const accountRows = collectionOf(source.accounts, counts);
    const accounts = accountRows.map(function (row) {
      return normaliseAccount(row, counts);
    }).filter(Boolean);

    // An account's ordinal replaces its id for transaction matching. The id is
    // read here only and never copied into any result.
    const ordinals = Object.create(null);
    accountRows.forEach(function (row, index) {
      if (!isRecord(row)) return;
      const id = firstOf(row, ['id', 'accountId', 'key']);
      if (id === undefined) return;
      const key = String(id);
      if (!Object.prototype.hasOwnProperty.call(ordinals, key)) ordinals[key] = index;
    });

    const transactions = collectionOf(source.transactions, counts).map(function (row) {
      return normaliseTransaction(row, counts, ordinals);
    }).filter(Boolean);

    return {
      accounts,
      transactions,
      loans: collectionOf(source.loans, counts).map(function (row) {
        return normaliseLoan(row, counts);
      }).filter(Boolean),
      goals: collectionOf(source.goals, counts).map(function (row) {
        return normaliseGoal(row, counts);
      }).filter(Boolean),
      holdings: collectionOf(source.holdings, counts).map(function (row) {
        return normaliseHolding(row, counts);
      }).filter(Boolean),
      counts
    };
  }

  function normalisePayload(payload) {
    const safe = normaliseInternal(payload);
    return {
      accounts: safe.accounts,
      transactions: safe.transactions,
      loans: safe.loans,
      goals: safe.goals,
      holdings: safe.holdings,
      warnings: warningsFrom(safe.counts)
    };
  }

  // Stable JSON: object keys are sorted code-unit style, arrays keep their
  // order, and cycles/undefined values are mapped to fixed markers.
  function stableJson(value, stack) {
    if (value === null || value === undefined) return 'null';
    if (typeof value !== 'object') {
      const text = JSON.stringify(value);
      return text === undefined ? 'null' : text;
    }
    if (stack.has(value)) return '"cycle"';
    stack.add(value);
    let text;
    if (Array.isArray(value)) {
      text = '[' + value.map(function (entry) {
        return stableJson(entry, stack);
      }).join(',') + ']';
    } else {
      text = '{' + Object.keys(value).sort().map(function (key) {
        return JSON.stringify(key) + ':' + stableJson(value[key], stack);
      }).join(',') + '}';
    }
    stack.delete(value);
    return text;
  }

  function fnv1a(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= text.length;
    hash = Math.imul(hash, 0x01000193) >>> 0;
    return ('00000000' + hash.toString(16)).slice(-8);
  }

  function digestSafe(kind, tuple) {
    const raw = typeof kind === 'string' ? kind.toLowerCase() : '';
    const prefix = raw.replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'x';
    const stack = new WeakSet();
    return prefix + ':' + fnv1a(stableJson(tuple, stack));
  }

  function tupleFor(kind, record) {
    switch (kind) {
      case 'account':
        return [record.type, round2(record.balance)];
      case 'tx': {
        const ordinal = ORDINALS.get(record);
        return [
          record.date, fixed2(record.amount), record.type, record.category,
          Number.isInteger(ordinal) ? ordinal : -1
        ];
      }
      case 'loan':
        return [
          round2(record.outstanding), round2(record.annualRate),
          round2(record.monthsRemaining), round2(record.monthlyEmi)
        ];
      case 'goal':
        return [round2(record.target), round2(record.current), String(record.targetDate || '').slice(0, 7)];
      case 'holding':
        return [record.type, round2(record.value), round2(record.units), round2(record.invested)];
      default:
        return [];
    }
  }

  function mergeCollection(collection, left, right, duplicates) {
    const kind = DIGEST_KINDS[collection];
    const seen = new Map();
    const merged = [];
    [['A', left], ['B', right]].forEach(function (pair) {
      const source = pair[0];
      pair[1].forEach(function (record) {
        // Digest the safe tuple before cloning: an account ordinal is metadata
        // on the normalised record, not a field on the merged result.
        const digest = digestSafe(kind, tupleFor(kind, record));
        if (seen.has(digest)) {
          seen.get(digest).source = 'both';
          duplicates[collection] += 1;
          return;
        }
        const clone = Object.assign({}, record, { source });
        seen.set(digest, clone);
        merged.push(clone);
      });
    });
    return merged;
  }

  function isBankCash(type) {
    const text = safeLabel(type);
    return BANK_CASH_WORDS.some(function (word) {
      return text === word || text.indexOf(word + ' ') === 0 ||
        text.indexOf(word + '-') === 0 || text.indexOf(word + '_') === 0;
    });
  }

  function summaryOf(merged, options) {
    const opts = isRecord(options) ? options : {};
    let assets = 0;
    let liabilities = 0;
    let bankCash = 0;

    merged.accounts.forEach(function (account) {
      const balance = money(account.balance);
      if (balance > 0) assets += balance;
      else if (balance < 0) liabilities += -balance;
      if (balance > 0 && isBankCash(account.type)) bankCash += balance;
    });
    merged.holdings.forEach(function (holding) {
      const value = money(holding.value);
      if (value > 0) assets += value;
      else if (value < 0) liabilities += -value;
    });
    merged.loans.forEach(function (loan) {
      const outstanding = money(loan.outstanding);
      if (outstanding > 0) liabilities += outstanding;
    });

    const requested = Number(opts.months);
    const months = Number.isFinite(requested) && requested > 0
      ? Math.min(60, Math.max(1, Math.floor(requested)))
      : 6;

    // Pure module: with no explicit now, anchor at the newest injected
    // transaction date instead of reading the clock. Empty data uses 1970-01-01.
    let anchor = { y: 1970, m: 1, d: 1 };
    merged.transactions.forEach(function (txn) {
      const parts = dateParts(txn.date, false);
      if (parts && dateKey(parts) > dateKey(anchor)) anchor = parts;
    });
    if (opts.now !== undefined && opts.now !== null) {
      const supplied = dateParts(opts.now, true);
      if (supplied) anchor = supplied;
    }

    const from = shiftMonths(anchor, -months);
    const low = dateKey(from);
    const high = dateKey(anchor);
    let income = 0;
    let expense = 0;
    merged.transactions.forEach(function (txn) {
      const parts = dateParts(txn.date, false);
      if (!parts) return;
      const key = dateKey(parts);
      if (key < low || key > high) return;
      const amount = money(txn.amount);
      if (txn.type === 'income') income += Math.max(0, amount);
      else if (txn.type === 'expense') expense += Math.max(0, amount);
    });

    const monthlyIncome = whole(income / months);
    const monthlyExpense = whole(expense / months);
    return {
      accountCount: merged.accounts.length,
      transactionCount: merged.transactions.length,
      loanCount: merged.loans.length,
      goalCount: merged.goals.length,
      holdingCount: merged.holdings.length,
      duplicateCount: 0,
      assets: whole(assets),
      liabilities: whole(liabilities),
      netWorth: whole(assets - liabilities),
      bankCash: whole(bankCash),
      monthlyIncome,
      monthlyExpense,
      netCashFlow: whole(monthlyIncome - monthlyExpense)
    };
  }

  function merge(payloadA, payloadB, options) {
    const left = normaliseInternal(payloadA);
    const right = normaliseInternal(payloadB);
    const duplicates = { accounts: 0, transactions: 0, loans: 0, goals: 0, holdings: 0, total: 0 };
    const merged = {};
    COLLECTIONS.forEach(function (collection) {
      merged[collection] = mergeCollection(collection, left[collection], right[collection], duplicates);
    });
    duplicates.total = COLLECTIONS.reduce(function (sum, collection) {
      return sum + duplicates[collection];
    }, 0);

    const counts = addCounts(left.counts, right.counts);
    const summary = summaryOf(merged, options);
    summary.duplicateCount = duplicates.total;

    return {
      warnings: warningsFrom(counts),
      duplicates,
      accounts: merged.accounts,
      transactions: merged.transactions,
      loans: merged.loans,
      goals: merged.goals,
      holdings: merged.holdings,
      summary
    };
  }

  const API = Object.freeze({ normalisePayload, digestSafe, merge });
  window.VMHouseholdMerge = API;
})();
