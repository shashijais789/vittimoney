// tax-planner.js — pure, on-device tax planning from a saved plan snapshot.
// Every slab, rebate, surcharge, cess and cap value comes from VMFinance; this
// module only sanitises inputs and describes deduction utilisation. No DOM,
// browser storage, network, timers or clock reads.

(function () {
  'use strict';

  // Only these slots cross the snapshot boundary. Any other input key
  // (profile name, e-mail, PAN, notes) must never reach the returned plan.
  const DEDUCTION_KEYS = [
    'sec80c', 'nps80ccd1b', 'sec80d', 'homeLoanInterest',
    'educationLoan', 'donation', 'savingsInterest', 'otherDeductions', 'hraExemption'
  ];
  const UTILISATION_ROWS = [
    { key: 'sec80c', label: 'Section 80C' },
    { key: 'nps80ccd1b', label: 'NPS · 80CCD(1B)' },
    { key: 'sec80d', label: 'Section 80D' },
    { key: 'homeLoanInterest', label: 'Home loan interest' },
    { key: 'savingsInterest', label: 'Savings interest' }
  ];
  const BASE_NOTES = [
    '80C, NPS, 80D, home-loan interest and savings-interest deductions reduce taxable income in the old regime only. The new regime uses the standard deduction.',
    'Capital gains, business income and other special cases are not modelled. Verify the ruleset before filing.',
    'This is a planning estimate, not tax advice.'
  ];
  const SELF_EMPLOYED_NOTE = 'Self-employed mode: old-regime deductions and the standard deduction are not applied. Utilisation rows still show declared amounts and caps, but unused headroom and ratios are zero because these deductions are not usable.';
  const EXTRA_80C_NOTE = 'The extra 80C amount is a what-if only. It is not saved and does not change new-regime tax.';

  function financeHelper() {
    const finance = typeof window !== 'undefined' && window.VMFinance
      ? window.VMFinance
      : (typeof globalThis !== 'undefined' ? globalThis.VMFinance : null);
    const missing = ['tax', 'getRuleset'].filter(function (key) {
      return !finance || typeof finance[key] !== 'function';
    });
    if (missing.length) {
      throw new Error('VMTaxPlanner requires window.VMFinance.' +
        missing.join(', window.VMFinance.') + '.');
    }
    return finance;
  }

  function money(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  }

  function has(object, key) {
    return !!object && Object.prototype.hasOwnProperty.call(object, key);
  }

  function asObject(value) {
    return value && typeof value === 'object' ? value : {};
  }

  // Overrides may select only a ruleset published by VMFinance; unknown ids
  // must fail loudly instead of silently falling back to the active ruleset.
  function validateRuleset(finance, id) {
    const rulesets = asObject(finance.rulesets);
    if (!has(rulesets, id)) {
      throw new Error('VMTaxPlanner: unknown ruleset "' + id + '". Known rulesets: ' +
        Object.keys(rulesets).join(', ') + '.');
    }
    return id;
  }

  // Always builds a fresh, fixed-shape object; snapshots are never mutated.
  function sanitiseDeductions(raw) {
    const source = asObject(raw);
    const deductions = {};
    DEDUCTION_KEYS.forEach(function (key) {
      deductions[key] = money(source[key]);
    });
    return deductions;
  }

  function extra80c(overrides) {
    return has(overrides, 'extraSec80c') ? money(overrides.extraSec80c) : 0;
  }

  function buildInput(snapshot, overrides) {
    const snap = asObject(snapshot);
    const opts = asObject(overrides);
    const inputs = asObject(snap.inputs);
    const finance = financeHelper();

    // The canonical snapshot income is MONTHLY; the tax engine takes annual.
    const monthly = money(inputs.income);
    const annualIncome = has(opts, 'annualIncome') ? money(opts.annualIncome) : monthly * 12;
    const salaried = has(opts, 'salaried')
      ? opts.salaried !== false
      : inputs.salaried !== false;

    const deductions = sanitiseDeductions(inputs.deductions);
    if (has(opts, 'deductions')) {
      const supplied = asObject(opts.deductions);
      DEDUCTION_KEYS.forEach(function (key) {
        if (has(supplied, key)) deductions[key] = money(supplied[key]);
      });
    }
    // What-if 80C is deliberately uncapped here; VMFinance and the
    // utilisation rows apply the ruleset cap to the declared amount.
    deductions.sec80c += extra80c(opts);

    const requested = has(opts, 'ruleset') && typeof opts.ruleset === 'string' && opts.ruleset.trim()
      ? opts.ruleset
      : null;
    const ruleset = requested !== null
      ? validateRuleset(finance, requested)
      : (snap.ruleset || finance.activeRuleset);

    return { annualIncome, salaried, deductions, ruleset, regime: 'auto' };
  }

  function compare(input) {
    const finance = financeHelper();
    const result = finance.tax(input);
    const oldTotal = money(asObject(result.old).total);
    const newTotal = money(asObject(result.new).total);
    const annualIncome = money(asObject(input).annualIncome);

    // `saving` is the estimated gap between regimes, not a guaranteed benefit.
    return Object.assign({}, result, {
      saving: Math.abs(oldTotal - newTotal),
      netMonthlyOld: Math.round((annualIncome - oldTotal) / 12),
      netMonthlyNew: Math.round((annualIncome - newTotal) / 12)
    });
  }

  function utilisation(input) {
    const source = asObject(input);
    const rules = financeHelper().getRuleset(source.ruleset);
    const caps = asObject(rules.caps);
    const deductions = asObject(source.deductions);
    // Self-employed income gets no old-regime deduction in VMFinance. Keep the
    // declared amounts and caps visible, but never suggest usable headroom.
    const salaried = source.salaried !== false;

    return UTILISATION_ROWS.map(function (meta) {
      const declared = money(deductions[meta.key]);
      const cap = money(caps[meta.key]);
      const used = Math.min(declared, cap);
      return {
        key: meta.key,
        label: meta.label,
        declared,
        cap,
        used,
        unused: salaried ? Math.max(0, cap - declared) : 0,
        ratio: salaried && cap > 0 ? used / cap : 0,
        oldRegimeOnly: true
      };
    });
  }

  function plan(snapshot, overrides) {
    const opts = asObject(overrides);
    const extra = extra80c(opts);
    const input = buildInput(snapshot, opts);
    const comparison = compare(input);
    const rows = utilisation(input);
    const notes = BASE_NOTES.slice();

    if (!input.salaried) notes.push(SELF_EMPLOYED_NOTE);
    if (extra > 0) notes.push(EXTRA_80C_NOTE);

    return { input, comparison, rows, notes, extraSec80c: extra };
  }

  const API = { buildInput, compare, utilisation, plan };
  if (typeof window !== 'undefined') window.VMTaxPlanner = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
