// debt-planner.js — pure, local-only payoff comparisons for saved loans.
// Reuses VMFinance.emi for missing EMIs; no DOM, storage, network or clock.

(function () {
  'use strict';

  const EPSILON = 1e-6;

  function financeHelper() {
    const finance = typeof window !== 'undefined' && window.VMFinance
      ? window.VMFinance
      : (typeof globalThis !== 'undefined' ? globalThis.VMFinance : null);
    if (!finance || typeof finance.emi !== 'function') {
      throw new Error('VMDebtPlanner requires window.VMFinance.emi to derive missing loan EMIs.');
    }
    return finance;
  }

  function number(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function firstDefined(record, keys) {
    for (const key of keys) {
      if (record[key] !== undefined && record[key] !== null) return record[key];
    }
    return undefined;
  }

  function round2(value) {
    return Math.round((number(value) + Number.EPSILON) * 100) / 100;
  }

  function compareIds(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  // Derived loans amortise with the exact instalment; supplied loans keep the
  // borrower's own payment authoritative in every strategy and budget.
  function paymentFor(loan) {
    return loan.emiExact !== undefined ? loan.emiExact : loan.emi;
  }

  function pad(value, width) {
    const text = String(value);
    return text.length >= width ? text : new Array(width - text.length + 1).join('0') + text;
  }

  function isValidMonth(value) {
    const match = /^(\d{4})-(\d{2})$/.exec(String(value || ''));
    return !!match && Number(match[2]) >= 1 && Number(match[2]) <= 12;
  }

  // Integer month arithmetic avoids Date and keeps labels deterministic.
  function monthLabel(startMonth, month) {
    if (!startMonth || month <= 0) return String(month);
    const match = /^(\d{4})-(\d{2})$/.exec(startMonth);
    const index = Number(match[1]) * 12 + (Number(match[2]) - 1) + (month - 1);
    return pad(Math.floor(index / 12), 4) + '-' + pad((index % 12) + 1, 2);
  }

  function normalizeLoans(loans) {
    const finance = financeHelper();
    const records = Array.isArray(loans) ? loans : [];
    const warnings = [];
    const normalized = [];

    records.forEach(function (record, index) {
      const name = String((record && firstDefined(record, ['name'])) || 'Loan');
      const principal = number(record && firstDefined(record, ['principal', 'amount', 'outstanding']));
      const months = Math.floor(number(record && firstDefined(record, ['monthsRemaining', 'months', 'tenureMonths'])));
      if (!(principal > 0) || !(months > 0)) {
        warnings.push('Skipped loan "' + name + '": principal and months must be positive.');
        return;
      }
      const annualRate = number(record && firstDefined(record, ['annualRate', 'rate', 'interestRate']));
      if (annualRate <= -100) {
        // A monthly rate at or below -100% has no meaningful amortisation.
        warnings.push('Skipped loan "' + name + '": annual rate must be above -100%.');
        return;
      }
      const suppliedEmi = number(record && firstDefined(record, ['monthlyEmi', 'emi']));
      // Displayed EMIs stay whole rupees, but a derived loan needs the exact
      // instalment to clear on its stated term; only result boundaries round.
      const derived = suppliedEmi > 0 ? null : finance.emi({ principal, annualRate, months });
      const derivedExact = derived ? firstDefined(derived, ['monthlyEmiExact', 'monthlyEmi']) : undefined;
      const emiExact = suppliedEmi > 0 ? suppliedEmi : number(derivedExact);
      const emi = suppliedEmi > 0 ? suppliedEmi : number(derived && derived.monthlyEmi);
      normalized.push({
        id: String((record && firstDefined(record, ['id'])) || 'loan-' + index),
        name,
        principal,
        annualRate,
        monthsRemaining: months,
        emi,
        emiExact,
        monthlyRate: annualRate / 100 / 12
      });
    });

    Object.defineProperty(normalized, 'warnings', { value: warnings, enumerable: false });
    return normalized;
  }

  function avalancheOrder(loans) {
    return loans.slice().sort(function (a, b) {
      return b.annualRate - a.annualRate || b.principal - a.principal || compareIds(a.id, b.id);
    });
  }

  function snowballOrder(loans) {
    return loans.slice().sort(function (a, b) {
      return a.principal - b.principal || compareIds(a.id, b.id);
    });
  }

  // Every strategy shares this month loop. Only the priority list and the
  // payment allocation differ; interest is always accrued on opening balances.
  function runScenario(strategy, loans, order, settings) {
    const balances = {};
    loans.forEach(function (loan) { balances[loan.id] = loan.principal; });

    const schedule = [];
    const budget = loans.reduce(function (sum, loan) { return sum + paymentFor(loan); }, 0) + settings.extraMonthly;
    let totalInterest = 0;
    let totalPaid = 0;

    for (let month = 1; month <= settings.maxMonths; month += 1) {
      const active = order.filter(function (loan) { return balances[loan.id] > EPSILON; });
      if (!active.length) break;

      const monthInterest = active.reduce(function (sum, loan) {
        const interest = balances[loan.id] * loan.monthlyRate;
        balances[loan.id] += interest;
        return sum + interest;
      }, 0);

      let monthPayment = 0;
      if (strategy === 'baseline') {
        active.forEach(function (loan) {
          const pay = Math.max(0, Math.min(paymentFor(loan), balances[loan.id]));
          balances[loan.id] -= pay;
          monthPayment += pay;
        });
      } else {
        // Minimums go to all but the priority target; the rest of the fixed
        // budget follows the same priority list when the target clears.
        const target = active[0];
        let remaining = budget;
        active.forEach(function (loan) {
          if (loan === target) return;
          const pay = Math.min(paymentFor(loan), balances[loan.id]);
          balances[loan.id] -= pay;
          monthPayment += pay;
          remaining -= pay;
        });
        active.forEach(function (loan) {
          if (!(remaining > EPSILON)) return;
          const pay = Math.min(remaining, balances[loan.id]);
          if (pay <= 0) return;
          balances[loan.id] -= pay;
          monthPayment += pay;
          remaining -= pay;
        });
      }

      totalInterest += monthInterest;
      totalPaid += monthPayment;

      const closing = {};
      loans.forEach(function (loan) {
        const balance = balances[loan.id];
        const cleared = Math.abs(balance) <= EPSILON;
        if (cleared) balances[loan.id] = 0;
        closing[loan.id] = cleared ? 0 : round2(balance);
      });
      schedule.push({
        month,
        monthLabel: monthLabel(settings.startMonth, month),
        payment: round2(monthPayment),
        interest: round2(monthInterest),
        principal: round2(Math.max(0, monthPayment - monthInterest)),
        balances: closing
      });
    }

    const feasible = loans.every(function (loan) { return balances[loan.id] <= EPSILON; });
    return {
      strategy,
      extraMonthly: settings.extraMonthly,
      order: order.map(function (loan) { return loan.id; }),
      months: schedule.length,
      // An unfinished plan has no payoff month; the schedule length is only a
      // cutoff, not a date on which the debt was actually cleared.
      payoffMonth: feasible && settings.startMonth
        ? monthLabel(settings.startMonth, schedule.length) : null,
      totalInterest: round2(totalInterest),
      totalPaid: round2(totalPaid),
      feasible,
      schedule,
      unresolved: loans.filter(function (loan) { return balances[loan.id] > EPSILON; })
    };
  }

  function finalize(raw, baseline) {
    // Savings against a baseline that never clears are arithmetically huge but
    // meaningless; keep each strategy's absolute figures and skip comparisons.
    const comparable = !!baseline && baseline.feasible;
    return {
      strategy: raw.strategy,
      extraMonthly: raw.extraMonthly,
      order: raw.order,
      months: raw.months,
      payoffMonth: raw.payoffMonth,
      totalInterest: raw.totalInterest,
      totalPaid: raw.totalPaid,
      interestSaved: comparable ? Math.max(0, round2(baseline.totalInterest - raw.totalInterest)) : 0,
      monthsSaved: comparable ? Math.max(0, baseline.months - raw.months) : 0,
      feasible: raw.feasible,
      schedule: raw.schedule
    };
  }

  function pickBest(avalanche, snowball, hasLoans) {
    if (!hasLoans) return { strategy: null, interestSaved: 0, monthsSaved: 0 };
    const candidates = [avalanche, snowball].filter(function (scenario) { return scenario.feasible; });
    if (!candidates.length) return { strategy: null, interestSaved: 0, monthsSaved: 0 };
    candidates.sort(function (a, b) {
      return a.totalInterest - b.totalInterest || a.months - b.months || compareIds(a.strategy, b.strategy);
    });
    const winner = candidates[0];
    // With a single loan and no extra payment the strategies are identical to
    // the baseline; calling one "recommended" would be an invented benefit.
    if (winner.interestSaved <= 0 && winner.monthsSaved <= 0) {
      return { strategy: null, interestSaved: 0, monthsSaved: 0 };
    }
    return { strategy: winner.strategy, interestSaved: winner.interestSaved, monthsSaved: winner.monthsSaved };
  }

  function compare(loans, options) {
    financeHelper();
    const opts = options || {};
    const normalized = normalizeLoans(loans);
    const warnings = (normalized.warnings || []).slice();
    const extra = Number(opts.extraMonthly);
    const rawMax = Number(opts.maxMonths);
    const settings = {
      extraMonthly: Number.isFinite(extra) && extra >= 0 ? extra : 0,
      maxMonths: Number.isInteger(rawMax) && rawMax >= 12 && rawMax <= 1200 ? rawMax : 600,
      startMonth: isValidMonth(opts.startMonth) ? String(opts.startMonth) : null
    };

    const rawBaseline = runScenario('baseline', normalized, normalized.slice(), settings);
    const rawAvalanche = runScenario('avalanche', normalized, avalancheOrder(normalized), settings);
    const rawSnowball = runScenario('snowball', normalized, snowballOrder(normalized), settings);
    const baseline = finalize(rawBaseline, null);
    const avalanche = finalize(rawAvalanche, baseline);
    const snowball = finalize(rawSnowball, baseline);

    [rawBaseline, rawAvalanche, rawSnowball].forEach(function (raw) {
      // An unpaid EMI leaves a balance at maxMonths; naming only supplied loan
      // names keeps the warning free of any other record data.
      raw.unresolved.forEach(function (loan) {
        const warning = 'Loan "' + loan.name + '" cannot clear within ' +
          settings.maxMonths + ' months at its current EMI.';
        if (warnings.indexOf(warning) === -1) warnings.push(warning);
      });
    });

    return {
      loans: normalized.map(function (loan) {
        return {
          id: loan.id,
          name: loan.name,
          principal: loan.principal,
          annualRate: loan.annualRate,
          monthsRemaining: loan.monthsRemaining,
          emi: loan.emi,
          emiExact: loan.emiExact,
          monthlyRate: loan.monthlyRate
        };
      }),
      baseline: baseline,
      avalanche: avalanche,
      snowball: snowball,
      best: pickBest(avalanche, snowball, normalized.length > 0),
      warnings: warnings
    };
  }

  const API = { compare, normalizeLoans };
  if (typeof window !== 'undefined') window.VMDebtPlanner = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
