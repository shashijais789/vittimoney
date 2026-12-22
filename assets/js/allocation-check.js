// allocation-check.js — pure, local-only illustrative mix comparison.
// All values come from injected records and an injected allocation ladder.
// The output carries only fixed labels and numbers: never notes, names, ids or
// advice. No DOM, clock, storage, network, timers or console access.

(function () {
  'use strict';

  const KEYS = ['emergency', 'taxSavings', 'debtFunds', 'equity'];
  const LABELS = {
    emergency: 'Emergency fund',
    taxSavings: 'Tax-saving',
    debtFunds: 'Debt funds',
    equity: 'Equity'
  };
  const EMPTY_MESSAGE =
    'No classified assets yet. Add accounts or holdings to see an illustrative mix.';
  const MIX_MESSAGE = 'Illustrative ranges only — use them as a review guide.';

  // Every read from caller-owned data goes through safeProp: hostile getters
  // and proxies must be treated as absent fields, never as thrown errors.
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

  function normaliseKey(value) {
    if (typeof value !== 'string') return '';
    return value.trim().toLowerCase();
  }

  function positiveNumber(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  function nonNegativeNumber(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }

  function round(value, places) {
    const scale = places === 2 ? 100 : 10;
    const sign = value < 0 ? -1 : 1;
    const rounded = sign * Math.round((Math.abs(value) + Number.EPSILON) * scale) / scale;
    return rounded === 0 ? 0 : rounded;
  }

  function round2(value) { return round(value, 2); }
  function round1(value) { return round(value, 1); }

  function eachRow(values, visit) {
    if (!Array.isArray(values)) return;
    const length = safeProp(values, 'length');
    if (!Number.isInteger(length) || length < 0) return;
    for (let index = 0; index < length; index += 1) {
      visit(safeProp(values, index));
    }
  }

  function readProfile(value) {
    const key = normaliseKey(value);
    if (key === 'conservative' || key === 'regular' || key === 'aggressive') return key;
    return 'regular';
  }

  // Ladder rows come from VMFinance.allocation(): camelCase bucket names and
  // numeric weights. debtRepayment is context only and never a mix bucket.
  function canonicalBucket(value) {
    const key = normaliseKey(value);
    if (key === 'emergency') return 'emergency';
    if (key === 'taxsavings') return 'taxSavings';
    if (key === 'debtfunds') return 'debtFunds';
    if (key === 'equity') return 'equity';
    return null;
  }

  function ladderWeights(raw) {
    const weights = { emergency: 0, taxSavings: 0, debtFunds: 0, equity: 0 };
    let validCount = 0;
    let total = 0;

    eachRow(raw, function (row) {
      if (!isRecord(row)) return;
      const bucket = canonicalBucket(safeProp(row, 'bucket'));
      if (bucket === null) return;
      const weight = nonNegativeNumber(safeProp(row, 'weight'));
      if (weight === null) return;
      validCount += 1;
      weights[bucket] += weight;
      total += weight;
    });

    if (validCount === 0 || total <= 0) {
      return { emergency: 25, taxSavings: 25, debtFunds: 25, equity: 25 };
    }
    return {
      emergency: round1(weights.emergency / total * 100),
      taxSavings: round1(weights.taxSavings / total * 100),
      debtFunds: round1(weights.debtFunds / total * 100),
      equity: round1(weights.equity / total * 100)
    };
  }

  function build(input) {
    const source = isRecord(input) ? input : {};
    const riskProfile = readProfile(safeProp(source, 'riskProfile'));
    const profileFromSnapshot =
      normaliseKey(safeProp(source, 'riskProfile')) === riskProfile;
    const weights = ladderWeights(safeProp(source, 'allocation'));

    const raw = { emergency: 0, taxSavings: 0, debtFunds: 0, equity: 0 };
    let unscoredRaw = 0;
    let loanRaw = 0;

    eachRow(safeProp(source, 'accounts'), function (row) {
      if (!isRecord(row)) return;
      const type = normaliseKey(safeProp(row, 'type'));
      if (type === 'credit' || type === 'loan') return;
      const balance = positiveNumber(safeProp(row, 'balance'));
      if (balance === null) return;
      raw.emergency += balance;
    });

    eachRow(safeProp(source, 'holdings'), function (row) {
      if (!isRecord(row)) return;
      const type = normaliseKey(safeProp(row, 'type'));
      const value = positiveNumber(safeProp(row, 'currentValue'));
      if (value === null) return;
      if (type === 'cash') raw.emergency += value;
      else if (type === 'epf' || type === 'ppf' || type === 'nps' || type === 'elss') {
        raw.taxSavings += value;
      } else if (type === 'debt') raw.debtFunds += value;
      else if (type === 'equity') raw.equity += value;
      else unscoredRaw += value;
    });

    eachRow(safeProp(source, 'loans'), function (row) {
      if (!isRecord(row)) return;
      const principal = positiveNumber(safeProp(row, 'principal'));
      if (principal === null) return;
      loanRaw += principal;
    });

    const amounts = {
      emergency: round2(raw.emergency),
      taxSavings: round2(raw.taxSavings),
      debtFunds: round2(raw.debtFunds),
      equity: round2(raw.equity)
    };
    const classifiedTotal = round2(
      amounts.emergency + amounts.taxSavings + amounts.debtFunds + amounts.equity
    );
    const hasClassifiedAssets = classifiedTotal > 0;

    const buckets = KEYS.map(function (key) {
      const pct = hasClassifiedAssets ? round1(amounts[key] / classifiedTotal * 100) : 0;
      const targetMin = Math.max(0, round1(weights[key] - 10));
      const targetMax = Math.min(100, round1(weights[key] + 10));
      let status = 'within';
      if (pct < targetMin) status = 'below';
      else if (pct > targetMax) status = 'above';
      return {
        key: key,
        label: LABELS[key],
        amount: amounts[key],
        pct: pct,
        targetMin: targetMin,
        targetMax: targetMax,
        status: status
      };
    });

    const outside = hasClassifiedAssets
      ? buckets.filter(function (bucket) { return bucket.status !== 'within'; })[0]
      : null;

    return {
      riskProfile: riskProfile,
      profileFromSnapshot: profileFromSnapshot,
      buckets: buckets,
      unscored: round2(unscoredRaw),
      loanContext: round2(loanRaw),
      classifiedTotal: classifiedTotal,
      hasClassifiedAssets: hasClassifiedAssets,
      nudge: outside
        ? outside.label + ' is ' + outside.status +
          ' the illustrative range — review whether this matches your profile.'
        : null,
      message: hasClassifiedAssets ? MIX_MESSAGE : EMPTY_MESSAGE
    };
  }

  const API = { build };
  if (typeof window !== 'undefined') window.VMAllocationCheck = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
