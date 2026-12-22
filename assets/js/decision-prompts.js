// decision-prompts.js — deterministic, local-only review questions.
// The caller injects an already-computed emergency-fund runway and tax plan.
// This module only selects questions, writes fixed copy and returns numeric
// input rows for display. No DOM, storage, network, timers or clock reads.
// It never echoes account names, notes, categories, record ids or dates.

(function () {
  'use strict';

  const MAX_PROMPTS = 2;
  const MIN_80C_HEADROOM = 1000;
  const BUFFER_HREF = 'planner/index.html#tool=sip-goal';
  const TAX_HREF = 'planner/index.html#tool=income-tax';
  const SAFE_HREFS = Object.freeze(new Set([BUFFER_HREF, TAX_HREF]));

  function asObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  // Hostile getters and revoked proxies are treated as absent fields.
  function safeProp(value, key) {
    try {
      return value === null || value === undefined ? undefined : value[key];
    } catch (error) {
      return undefined;
    }
  }

  // Numeric strings are accepted because snapshot forms produce them. Blanks,
  // booleans, objects and non-finite values are treated as missing.
  function finiteNumber(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function nonNegative(value) {
    const number = finiteNumber(value);
    return number === null ? null : Math.max(0, number);
  }

  function defaultMoney(value) {
    const number = finiteNumber(value);
    return '₹' + Math.round(number === null ? 0 : number).toLocaleString('en-IN');
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function monthsText(value) {
    const months = round1(Math.max(0, value));
    return months + (months === 1 ? ' month' : ' months');
  }

  // Adjective form: "6-month" rather than "6 months" before a noun.
  function monthsLabel(value) {
    return round1(Math.max(0, value)) + '-month';
  }

  function row(key, label, value, unit) {
    return Object.freeze({ key, label, value, unit });
  }

  function safeHref(href) {
    return SAFE_HREFS.has(href) ? href : '';
  }

  function prompt(data) {
    const href = safeHref(data.href);
    if (!href) return null;
    return Object.freeze({
      id: data.id,
      question: data.question,
      detail: data.detail,
      href,
      cta: data.cta,
      linkLabel: data.linkLabel || data.cta,
      why: data.why,
      rows: Object.freeze(data.rows)
    });
  }

  // Buffer questions need a real cash balance, a real outflow and a real
  // target. Without all three there is no defensible question to ask.
  function bufferPrompt(runway, formatMoney, options) {
    const source = asObject(runway);
    const opts = asObject(options);
    const liquid = nonNegative(safeProp(source, 'liquidBalance'));
    const outflow = nonNegative(safeProp(source, 'monthlyOutflow'));
    const targetMonths = finiteNumber(safeProp(source, 'targetMonths'));
    const targetBalance = nonNegative(safeProp(source, 'targetBalance'));
    if (liquid === null || liquid <= 0) return null;
    if (outflow === null || outflow <= 0) return null;
    if (targetMonths === null || targetMonths <= 0) return null;
    if (targetBalance === null || targetBalance <= 0) return null;
    if (liquid === targetBalance) return null;

    const covered = nonNegative(safeProp(source, 'monthsCovered'));
    const displayedMonths = covered === null ? liquid / outflow : covered;
    const surplus = liquid - targetBalance;
    const defaultTarget = opts.targetMonthsDefault !== false;
    const targetPhrase = defaultTarget
      ? monthsLabel(targetMonths) + ' default target'
      : monthsLabel(targetMonths) + ' cash buffer';
    const targetWhy = defaultTarget
      ? 'a ' + monthsLabel(targetMonths) + ' default target'
      : 'the target months you saved';
    const rows = [
      row('bankCash', 'Bank and cash', liquid, 'currency'),
      row('monthlyEssentials', 'Monthly essentials + loan EMIs', outflow, 'currency'),
      row('targetMonths', 'Target months', targetMonths, 'months'),
      row('targetBuffer', 'Target buffer', targetBalance, 'currency')
    ];

    if (surplus > 0.5) {
      rows.push(row('aboveTarget', 'Above target', surplus, 'currency'));
      return prompt({
        id: 'buffer-surplus',
        question: 'You have ' + formatMoney(surplus) + ' above ' +
          (defaultTarget ? 'a ' : 'your ') + targetPhrase +
          '. Would you like to review where it could work next?',
        detail: 'Saved bank and cash balances total ' + formatMoney(liquid) +
          ' against a ' + formatMoney(targetBalance) + ' target. That leaves ' +
          formatMoney(surplus) + ' above the target.',
        href: BUFFER_HREF,
        cta: 'Plan a monthly goal',
        linkLabel: 'Plan a monthly goal for your cash buffer',
        why: 'Uses saved bank and cash balances, saved monthly expenses and loan EMIs, plus ' +
          targetWhy + '. Nothing is uploaded.',
        rows
      });
    }

    const gap = targetBalance - liquid;
    rows.push(row('gap', 'Gap to target', gap, 'currency'));
    return prompt({
      id: 'buffer-gap',
      question: 'Your cash buffer covers ' + monthsText(displayedMonths) +
        (defaultTarget ? ' of a ' + targetPhrase : '') +
        '. Would you like to plan the gap?',
      detail: 'Saved bank and cash balances total ' + formatMoney(liquid) +
        ' against a ' + formatMoney(targetBalance) + ' target. The gap is ' +
        formatMoney(gap) + ' to reach ' +
        (defaultTarget ? 'the ' + targetPhrase : monthsText(targetMonths) + ' of cover') + '.',
      href: BUFFER_HREF,
      cta: 'Plan a monthly goal',
      linkLabel: 'Plan a monthly goal for your cash-buffer gap',
      why: 'Uses saved bank and cash balances, saved monthly expenses and loan EMIs, plus ' +
        targetWhy + '. Nothing is uploaded.',
      rows
    });
  }

  function taxRow(tax, key) {
    const rows = safeProp(tax, 'rows');
    if (!Array.isArray(rows)) return null;
    for (let index = 0; index < rows.length; index += 1) {
      const entry = safeProp(rows, index);
      if (entry && safeProp(entry, 'key') === key) return entry;
    }
    return null;
  }

  function taxPrompt(tax, formatMoney) {
    const plan = asObject(tax);
    const input = asObject(safeProp(plan, 'input'));
    const annualIncome = nonNegative(safeProp(input, 'annualIncome'));
    if (annualIncome === null || annualIncome <= 0) return null;
    if (safeProp(input, 'salaried') === false) return null;

    const comparison = asObject(safeProp(plan, 'comparison'));
    const oldTax = nonNegative(safeProp(asObject(safeProp(comparison, 'old')), 'total'));
    const newTax = nonNegative(safeProp(asObject(safeProp(comparison, 'new')), 'total'));
    // If neither regime estimates any tax, unused 80C room cannot reduce a
    // liability today, so the question would be noise.
    if (!((oldTax !== null && oldTax > 0) || (newTax !== null && newTax > 0))) return null;

    const sec80c = taxRow(plan, 'sec80c');
    const declared = nonNegative(safeProp(sec80c, 'declared'));
    const cap = nonNegative(safeProp(sec80c, 'cap'));
    const unused = nonNegative(safeProp(sec80c, 'unused'));
    if (declared === null || cap === null || cap <= 0) return null;
    if (unused === null || unused < MIN_80C_HEADROOM) return null;

    // Honest caveat: old-regime room cannot lower a tax bill when the new
    // regime already estimates less tax. Still ask, but say so plainly.
    const newRegimeWins = oldTax !== null && newTax !== null && newTax < oldTax;

    return prompt({
      id: 'tax-80c',
      question: 'You have ' + formatMoney(unused) +
        ' of unused Section 80C room. Would you like to review it?',
      detail: 'You have declared ' + formatMoney(declared) + ' against the ' +
        formatMoney(cap) + ' Section 80C cap. This room applies to the old regime only; ' +
        'the new regime uses the standard deduction. ' +
        (newRegimeWins
          ? 'The new regime currently estimates lower tax, so this room may not change what you pay.'
          : 'Compare both before acting.'),
      href: TAX_HREF,
      cta: 'Review income tax',
      linkLabel: 'Review income tax and Section 80C deductions',
      why: 'Built from your saved annual income, declared deductions and the current Section 80C cap. Nothing is uploaded.',
      rows: [
        row('annualIncome', 'Annual income', annualIncome, 'currency'),
        row('declared80c', 'Declared 80C', declared, 'currency'),
        row('cap80c', '80C cap', cap, 'currency'),
        row('unused80c', 'Unused room', unused, 'currency')
      ]
    });
  }

  function build(input, options) {
    const source = asObject(input);
    const opts = asObject(options);
    const formatMoney = typeof opts.formatMoney === 'function' ? opts.formatMoney : defaultMoney;
    const prompts = [];

    const buffer = bufferPrompt(safeProp(source, 'runway'), formatMoney, opts);
    if (buffer) prompts.push(buffer);
    if (prompts.length >= MAX_PROMPTS) return Object.freeze(prompts);

    const tax = taxPrompt(safeProp(source, 'tax'), formatMoney);
    if (tax) prompts.push(tax);
    return Object.freeze(prompts);
  }

  const API = Object.freeze({
    build,
    MAX_PROMPTS,
    MIN_80C_HEADROOM,
    SAFE_HREFS
  });
  if (typeof window !== 'undefined') window.VMDecisionPrompts = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
