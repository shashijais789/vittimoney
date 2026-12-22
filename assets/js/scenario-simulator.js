// scenario-simulator.js — pure, local-only what-if comparisons.
// All math comes from VMFinance; this module only normalises inputs and chooses
// which scenarios to show. No DOM, storage, network, timers or clock reads.

(function () {
  'use strict';

  const REQUIRED = ['tax', 'fire', 'sipFV', 'cashflow'];
  // Only numeric deduction slots are carried through: arbitrary input keys
  // (notes, profile names) must never reach the returned inputs.
  const DEDUCTION_KEYS = [
    'sec80c', 'nps80ccd1b', 'sec80d', 'homeLoanInterest',
    'educationLoan', 'donation', 'savingsInterest', 'otherDeductions', 'hraExemption'
  ];
  const META = {
    baseline: { label: 'Today', description: 'Your current snapshot.' },
    'extra-sip': {
      label: 'Invest more',
      description: 'Adds the extra monthly amount to your current assumed SIP.'
    },
    'early-retirement': {
      label: 'Retire sooner',
      description: 'Uses the earlier retirement age and assumes the same monthly SIP.'
    },
    raise: {
      label: 'Get a raise',
      description: 'Recalculates tax and assumes the full extra net income is invested.'
    }
  };

  function financeHelper() {
    const finance = typeof window !== 'undefined' && window.VMFinance
      ? window.VMFinance
      : (typeof globalThis !== 'undefined' ? globalThis.VMFinance : null);
    const missing = REQUIRED.filter(function (key) {
      return !finance || typeof finance[key] !== 'function';
    });
    if (missing.length) {
      throw new Error('VMScenarioSimulator requires window.VMFinance.' +
        missing.join(', window.VMFinance.') + '.');
    }
    return finance;
  }

  function finite(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function orDefault(value, fallback) {
    const n = finite(value);
    return n === null ? fallback : n;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function money(value) {
    return Math.max(0, orDefault(value, 0));
  }

  function round2(value) {
    return Math.round((orDefault(value, 0) + Number.EPSILON) * 100) / 100;
  }

  function normalize(raw) {
    const input = raw && typeof raw === 'object' ? raw : {};
    const source = input.deductions && typeof input.deductions === 'object'
      ? input.deductions : {};
    const deductions = {};
    DEDUCTION_KEYS.forEach(function (key) {
      if (source[key] === undefined || source[key] === null) return;
      deductions[key] = money(source[key]);
    });

    const currentAge = clamp(orDefault(input.currentAge, 30), 0, 100);
    const targetAge = clamp(orDefault(input.targetAge, 60), currentAge, 100);
    const ruleset = typeof input.ruleset === 'string' && input.ruleset.trim()
      ? input.ruleset : null;

    return {
      currentAge,
      targetAge,
      monthlyIncome: money(input.monthlyIncome),
      monthlyExpenses: money(input.monthlyExpenses),
      currentCorpus: money(input.currentCorpus),
      monthlySip: money(input.monthlySip),
      expectedReturn: orDefault(input.expectedReturn, 8),
      inflation: orDefault(input.inflation, 6),
      swr: clamp(orDefault(input.swr, 4), 0.1, 20),
      lifestyle: input.lifestyle,
      partTimeIncome: money(input.partTimeIncome),
      salaried: input.salaried !== false,
      deductions,
      ruleset,
      emiOutflow: money(input.emiOutflow),
      extraMonthlySip: input.extraMonthlySip === undefined || input.extraMonthlySip === null
        ? 5000 : money(input.extraMonthlySip),
      retireAtAge: orDefault(input.retireAtAge, 55),
      raisePercent: Math.max(0, orDefault(input.raisePercent, 10)),
      returnSpread: clamp(orDefault(input.returnSpread, 2), 0, 10)
    };
  }

  function callTax(F, n, monthlyIncome) {
    return F.tax({
      annualIncome: monthlyIncome * 12,
      salaried: n.salaried,
      deductions: n.deductions,
      regime: 'auto',
      ruleset: n.ruleset
    });
  }

  function callCashflow(F, n, monthlyIncome, tax) {
    return F.cashflow({
      grossMonthlyIncome: monthlyIncome,
      taxResult: tax,
      actualMonthlyExpenses: n.monthlyExpenses,
      emiOutflow: n.emiOutflow,
      desiredMonthlySavings: 0
    });
  }

  function callFire(F, n, targetAge, lifestyle) {
    return F.fire({
      currentAge: n.currentAge,
      targetAge,
      monthlyExpenses: n.monthlyExpenses,
      currentCorpus: n.currentCorpus,
      inflation: n.inflation,
      expectedReturn: n.expectedReturn,
      swr: n.swr,
      lifestyle,
      partTimeIncome: n.partTimeIncome
    });
  }

  function simulate(input) {
    const F = financeHelper();
    const n = normalize(input);
    const warnings = [];

    const baselineTax = callTax(F, n, n.monthlyIncome);
    const baselineCash = callCashflow(F, n, n.monthlyIncome, baselineTax);
    // Let the FIRE helper decide which lifestyle values it knows, then reuse
    // that exact value everywhere instead of duplicating its lookup here.
    const baselineFire = callFire(F, n, n.targetAge, n.lifestyle);
    n.lifestyle = baselineFire.lifestyle;

    const definitions = [{
      id: 'baseline',
      income: n.monthlyIncome,
      monthlySip: n.monthlySip,
      targetAge: n.targetAge,
      tax: baselineTax,
      cash: baselineCash,
      fire: baselineFire
    }];

    if (n.extraMonthlySip > 0) {
      definitions.push({
        id: 'extra-sip',
        income: n.monthlyIncome,
        monthlySip: n.monthlySip + n.extraMonthlySip,
        targetAge: n.targetAge,
        tax: baselineTax,
        cash: baselineCash,
        fire: baselineFire
      });
    } else {
      warnings.push('Invest more scenario skipped: extra monthly investment ' +
        n.extraMonthlySip + ' is not positive.');
    }

    if (n.currentAge < n.retireAtAge && n.retireAtAge < n.targetAge) {
      definitions.push({
        id: 'early-retirement',
        income: n.monthlyIncome,
        monthlySip: n.monthlySip,
        targetAge: n.retireAtAge,
        tax: baselineTax,
        cash: baselineCash,
        fire: callFire(F, n, n.retireAtAge, n.lifestyle)
      });
    } else {
      warnings.push('Retire sooner scenario skipped: retire-at age ' + n.retireAtAge +
        ' is not between current age ' + n.currentAge + ' and target age ' + n.targetAge + '.');
    }

    if (n.raisePercent > 0) {
      const income = n.monthlyIncome * (1 + n.raisePercent / 100);
      const tax = callTax(F, n, income);
      const cash = callCashflow(F, n, income, tax);
      definitions.push({
        id: 'raise',
        income,
        monthlySip: n.monthlySip + Math.max(0, cash.netMonthly - baselineCash.netMonthly),
        targetAge: n.targetAge,
        tax,
        cash,
        fire: baselineFire
      });
    } else {
      warnings.push('Get a raise scenario skipped: raise percent ' + n.raisePercent +
        ' is not positive.');
    }

    const horizonMonths = definitions.reduce(function (max, definition) {
      return Math.max(max, definition.fire.months);
    }, 0);
    const horizonYears = Math.ceil(horizonMonths / 12);
    const years = [];
    for (let year = 0; year <= horizonYears; year += 1) years.push(year);

    const rates = {
      low: Math.max(0, n.expectedReturn - n.returnSpread),
      base: n.expectedReturn,
      high: n.expectedReturn + n.returnSpread
    };
    const notes = [
      'Uses the shared tax, cash-flow, FIRE and SIP engines.',
      'Achievability reflects the assumed SIP, not the required SIP.',
      'Targets are in future rupees: retiring sooner shows a smaller figure only because fewer years of inflation apply — in today’s money it is the same. A longer retirement may need a lower withdrawal rate (3–3.25%).'
    ];

    const scenarios = [];
    const series = [];

    definitions.forEach(function (definition) {
      const projections = {};
      ['low', 'base', 'high'].forEach(function (band) {
        projections[band] = F.sipFV({
          corpus: n.currentCorpus,
          monthlySip: definition.monthlySip,
          months: definition.fire.months,
          annualRate: rates[band]
        });
      });

      const target = definition.fire.targetAtRetirement;
      const projectedValue = {
        low: round2(projections.low.futureValue),
        base: round2(projections.base.futureValue),
        high: round2(projections.high.futureValue)
      };

      let projectedAge = null;
      if (target <= n.currentCorpus) {
        projectedAge = round2(n.currentAge);
      } else {
        const crossing = projections.base.schedule.find(function (row) {
          return row.closing >= target;
        });
        if (crossing) projectedAge = round2(n.currentAge + crossing.month / 12);
      }

      const meta = META[definition.id];
      scenarios.push({
        id: definition.id,
        label: meta.label,
        description: meta.description,
        assumptions: {
          monthlyIncome: round2(definition.income),
          monthlySip: round2(definition.monthlySip),
          targetAge: definition.targetAge,
          expectedReturn: round2(n.expectedReturn),
          returnSpread: round2(n.returnSpread),
          annualReturnLow: round2(rates.low),
          annualReturnBase: round2(rates.base),
          annualReturnHigh: round2(rates.high),
          raisePercent: round2(n.raisePercent),
          extraMonthlySip: round2(n.extraMonthlySip)
        },
        tax: {
          tax: definition.tax.tax,
          netMonthly: definition.tax.netMonthly,
          regime: definition.tax.regime,
          effectiveRate: definition.tax.effectiveRate
        },
        cashflow: {
          actualSavings: definition.cash.actualSavings,
          savingsRate: definition.cash.savingsRate
        },
        target,
        requiredSip: definition.fire.requiredMonthlySip,
        monthlySip: round2(definition.monthlySip),
        monthlyIncome: round2(definition.income),
        targetAge: definition.targetAge,
        projectedValue,
        projectedAge,
        achievable: projectedValue.base >= target,
        shortfall: round2(Math.max(0, target - projectedValue.base)),
        notes: notes.slice()
      });

      const points = years.map(function (year) {
        const month = Math.min(year * 12, definition.fire.months);
        let low = n.currentCorpus;
        let base = n.currentCorpus;
        let high = n.currentCorpus;
        if (month > 0) {
          const index = month - 1;
          low = round2(projections.low.schedule[index].closing);
          base = round2(projections.base.schedule[index].closing);
          high = round2(projections.high.schedule[index].closing);
        }
        return { year, age: round2(n.currentAge + year), low, base, high };
      });
      series.push({ scenarioId: definition.id, points });
    });

    const candidates = scenarios
      .map(function (scenario, index) { return { scenario, index }; })
      .filter(function (entry) { return entry.scenario.projectedAge !== null; });
    candidates.sort(function (a, b) {
      return a.scenario.projectedAge - b.scenario.projectedAge ||
        b.scenario.projectedValue.base - a.scenario.projectedValue.base ||
        a.index - b.index;
    });
    const earliest = candidates[0];
    const baseline = scenarios[0];

    return {
      inputs: Object.assign({}, n),
      scenarios,
      fan: { years, series },
      summary: {
        baselineTarget: baseline.target,
        baselineProjectedValue: baseline.projectedValue.base,
        earliestTargetScenarioId: earliest ? earliest.scenario.id : null,
        earliestTargetAge: earliest ? earliest.scenario.projectedAge : null
      },
      warnings
    };
  }

  const API = { simulate };
  if (typeof window !== 'undefined') window.VMScenarioSimulator = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
