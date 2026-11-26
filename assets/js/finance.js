// finance.js — shared, pure finance math for every VittiMoney page.
// No DOM, no storage, no network. All money values are plain numbers in the
// user's entered currency (INR by default); UI code handles formatting.

(function () {
  'use strict';

  // Slabs, rebates, surcharge and deduction caps are copied from the existing
  // calculator, then checked against the official PIB Budget 2025-26 release.
  // Budget 2026-27 announced no change to personal slab rates, so FY2026_27
  // carries the same numbers forward with marginal relief added.
  const TAX_BASE = {
    slabsNew: [
      { upTo: 400000, rate: 0 }, { upTo: 800000, rate: 0.05 },
      { upTo: 1200000, rate: 0.10 }, { upTo: 1600000, rate: 0.15 },
      { upTo: 2000000, rate: 0.20 }, { upTo: 2400000, rate: 0.25 },
      { upTo: Infinity, rate: 0.30 }
    ],
    slabsOld: [
      { upTo: 250000, rate: 0 }, { upTo: 500000, rate: 0.05 },
      { upTo: 1000000, rate: 0.20 }, { upTo: Infinity, rate: 0.30 }
    ],
    surchargeNew: [
      { threshold: 20000000, rate: 0.25 },
      { threshold: 10000000, rate: 0.15 },
      { threshold: 5000000, rate: 0.10 }
    ],
    surchargeOld: [
      { threshold: 50000000, rate: 0.37 },
      { threshold: 20000000, rate: 0.25 },
      { threshold: 10000000, rate: 0.15 },
      { threshold: 5000000, rate: 0.10 }
    ],
    rebateNew: { threshold: 1200000, max: 60000 },
    rebateOld: { threshold: 500000, max: 12500 },
    standardDeductionOld: 50000,
    standardDeductionNew: 75000,
    caps: {
      sec80c: 150000,
      nps80ccd1b: 50000,
      sec80d: 100000,
      homeLoanInterest: 200000,
      savingsInterest: 10000
    },
    cessRate: 0.04
  };

  const RULESETS = {
    FY2025_26: Object.assign({}, TAX_BASE, {
      id: 'FY2025_26',
      status: 'baseline-from-existing-calculator',
      statusLabel: 'Baseline slabs',
      asOf: 'FY 2025-26',
      note: 'FY 2025-26 baseline. Verify before filing.'
    }),
    FY2026_27: Object.assign({}, TAX_BASE, {
      id: 'FY2026_27',
      status: 'official-pib-carryforward',
      statusLabel: 'Official slabs',
      asOf: 'FY 2026-27 / AY 2027-28',
      note: 'Slabs from PIB Budget 2025-26; Budget 2026-27 announced no personal-slab change. Verify before filing.',
      sources: [
        'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2098406',
        'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2221458'
      ],
      marginalReliefNew: { threshold: 1200000 }
    })
  };

  let activeRulesetId = 'FY2026_27';

  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  // Input guard for interest/return/inflation fields. Blank, partial and
  // non-numeric values are invalid; zero is a legitimate rate.
  function validRate(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0;
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (trimmed === '') return false;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0;
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, num(v)));
  }

  function cap(v, max) {
    const n = num(v);
    return n > 0 ? Math.min(n, max) : 0;
  }

  function monthlyRate(annualRate) {
    return num(annualRate) / 100 / 12;
  }

  function fvaf(i, months) {
    if (months <= 0) return 0;
    if (Math.abs(i) < 1e-12) return months;
    return ((Math.pow(1 + i, months) - 1) / i) * (1 + i);
  }

  function roundMoney(n) {
    return Math.round(num(n));
  }

  function slabTax(income, slabs) {
    let tax = 0;
    let prev = 0;
    for (const s of slabs) {
      if (income <= prev) break;
      tax += (Math.min(income, s.upTo) - prev) * s.rate;
      prev = s.upTo;
    }
    return tax;
  }

  function computeRegime(taxableIncome, slabs, surTable, rebate, rules) {
    const slab = roundMoney(slabTax(taxableIncome, slabs));
    const marginal = rebate === rules.rebateNew
      ? rules.marginalReliefNew
      : rules.marginalReliefOld;
    let rebateAmount = 0;
    if (rebate && taxableIncome <= rebate.threshold) {
      rebateAmount = Math.min(slab, rebate.max);
    } else if (marginal && taxableIncome > marginal.threshold) {
      // Section 87A marginal relief: tax must not exceed the income above the
      // rebate threshold. This avoids a cliff just above ₹12 lakh.
      rebateAmount = Math.max(0, slab - (taxableIncome - marginal.threshold));
    }
    let base = Math.max(0, slab - rebateAmount);

    let threshold = 0;
    for (const s of surTable) {
      if (taxableIncome > s.threshold) {
        threshold = s.threshold;
        break;
      }
    }

    let surcharge = 0;
    if (threshold > 0) {
      const index = surTable.findIndex((s) => s.threshold === threshold);
      const rate = surTable[index].rate;
      // surTable runs high → low. Income just below this threshold still bore
      // the next lower band's surcharge, so marginal relief must preserve it;
      // omitting it drops total tax by a whole band when ₹1 crosses the edge.
      const lowerRate = index + 1 < surTable.length ? surTable[index + 1].rate : 0;
      surcharge = base * rate;
      const taxAtThreshold = slabTax(threshold, slabs) * (1 + lowerRate);
      const surchargeCap = taxAtThreshold + (taxableIncome - threshold) - base;
      surcharge = clamp(surcharge, 0, surchargeCap);
    }

    const totalBeforeCess = base + roundMoney(surcharge);
    const cess = Math.round(totalBeforeCess * rules.cessRate);
    const total = roundMoney(totalBeforeCess + cess);

    return {
      taxable: roundMoney(taxableIncome),
      slab,
      rebate: roundMoney(rebateAmount),
      marginalRelief: marginal && taxableIncome > marginal.threshold
        ? roundMoney(rebateAmount)
        : 0,
      surcharge: roundMoney(surcharge),
      cess,
      total,
      effectiveRate: taxableIncome > 0 ? (total / taxableIncome) * 100 : 0
    };
  }

  function getRuleset(id) {
    const rules = RULESETS[id || activeRulesetId];
    if (!rules) throw new Error('Unknown tax ruleset: ' + id);
    return rules;
  }

  function tax(input) {
    input = input || {};
    const rules = getRuleset(input.ruleset);
    const annualIncome = Math.max(0, num(input.annualIncome));
    const salaried = input.salaried !== false;
    const d = input.deductions || {};

    if (annualIncome <= 0) {
      return {
        ruleset: rules.id,
        status: rules.status,
        statusLabel: rules.statusLabel,
        asOf: rules.asOf,
        annualIncome: 0,
        old: computeRegime(0, rules.slabsOld, rules.surchargeOld, rules.rebateOld, rules),
        new: computeRegime(0, rules.slabsNew, rules.surchargeNew, rules.rebateNew, rules),
        recommended: 'new',
        tax: 0,
        netAnnual: 0,
        netMonthly: 0,
        effectiveRate: 0,
        marginalRate: 0
      };
    }

    const oldDeductions = salaried
      ? cap(d.sec80c, rules.caps.sec80c) +
        cap(d.nps80ccd1b, rules.caps.nps80ccd1b) +
        cap(d.sec80d, rules.caps.sec80d) +
        cap(d.homeLoanInterest, rules.caps.homeLoanInterest) +
        num(d.educationLoan) +
        num(d.donation) +
        cap(d.savingsInterest, rules.caps.savingsInterest) +
        num(d.otherDeductions)
      : 0;

    const hraExemption = salaried ? num(d.hraExemption) : 0;
    const standardOld = salaried ? rules.standardDeductionOld : 0;
    const standardNew = salaried ? rules.standardDeductionNew : 0;

    const oldBase = Math.max(0, annualIncome - hraExemption - standardOld - oldDeductions);
    const newBase = Math.max(0, annualIncome - standardNew);

    const oldResult = computeRegime(oldBase, rules.slabsOld, rules.surchargeOld, rules.rebateOld, rules);
    const newResult = computeRegime(newBase, rules.slabsNew, rules.surchargeNew, rules.rebateNew, rules);

    const recommended = oldResult.total < newResult.total ? 'old' : 'new';
    const regime = input.regime === 'old' || input.regime === 'new' ? input.regime : recommended;
    const chosen = regime === 'old' ? oldResult : newResult;
    const netAnnual = annualIncome - chosen.total;

    function marginalRateFor(taxable, slabs) {
      let prev = 0;
      for (const s of slabs) {
        if (taxable <= s.upTo) return s.rate * 100;
        prev = s.upTo;
      }
      return prev > 0 ? slabs[slabs.length - 1].rate * 100 : 0;
    }

    return {
      ruleset: rules.id,
      status: rules.status,
      statusLabel: rules.statusLabel,
      asOf: rules.asOf,
      annualIncome: roundMoney(annualIncome),
      deductionsUsed: roundMoney(oldDeductions),
      standardDeductionUsed: regime === 'old' ? standardOld : standardNew,
      old: oldResult,
      new: newResult,
      recommended,
      regime,
      taxableIncome: chosen.taxable,
      tax: chosen.total,
      surcharge: chosen.surcharge,
      cess: chosen.cess,
      rebate: chosen.rebate,
      netAnnual: roundMoney(netAnnual),
      netMonthly: roundMoney(netAnnual / 12),
      effectiveRate: annualIncome > 0 ? (chosen.total / annualIncome) * 100 : 0,
      marginalRate: marginalRateFor(
        chosen.taxable,
        regime === 'old' ? rules.slabsOld : rules.slabsNew
      )
    };
  }

  function emi(input) {
    input = input || {};
    const principal = Math.max(0, num(input.principal));
    const months = Math.max(0, Math.floor(num(input.months)));
    const i = monthlyRate(input.annualRate);
    function unamortizable() {
      // No safe instalment amortises this input; keep every field finite so
      // callers can treat a zero EMI as an underpayment instead of NaN/Infinity.
      return {
        monthlyEmi: 0, monthlyEmiExact: 0, finalPayment: 0,
        totalInterest: 0, totalPayable: principal, schedule: []
      };
    }
    if (months === 0 || principal === 0 || i <= -1) return unamortizable();

    let monthlyEmiExact;
    if (Math.abs(i) < 1e-12) {
      monthlyEmiExact = principal / months;
    } else {
      // The discounted form cannot overflow on (1 + i)^months at high rates.
      const discount = Math.pow(1 + i, -months);
      monthlyEmiExact = Number.isFinite(discount)
        ? principal * i / (1 - discount)
        : 0;
    }
    if (!Number.isFinite(monthlyEmiExact) || monthlyEmiExact <= 0) return unamortizable();

    // One payment model: the displayed instalment is a whole rupee, the exact
    // instalment drives amortisation, and the final instalment absorbs the
    // rounding residue so the rounded totals repay the principal exactly.
    const monthlyEmi = roundMoney(monthlyEmiExact);
    const exactTotal = monthlyEmiExact * months;
    if (!Number.isFinite(exactTotal)) return unamortizable();
    const finalPayment = Math.max(0, roundMoney(exactTotal) - monthlyEmi * (months - 1));
    const totalPayable = monthlyEmi * (months - 1) + finalPayment;
    return {
      monthlyEmi,
      monthlyEmiExact,
      finalPayment,
      totalInterest: totalPayable - principal,
      totalPayable,
      schedule: []
    };
  }

  function simulateSip(corpus, monthlySip, months, i) {
    let balance = num(corpus);
    let invested = num(corpus);
    const rows = [];
    for (let m = 1; m <= months; m++) {
      const opening = balance;
      const sip = num(monthlySip);
      balance += sip;
      balance *= (1 + i);
      invested += sip;
      rows.push({
        month: m,
        opening,
        sip,
        growth: balance - opening - sip,
        closing: balance,
        invested
      });
    }
    return { balance, invested, rows };
  }

  function sipFV(input) {
    input = input || {};
    const corpus = Math.max(0, num(input.corpus));
    const monthlySip = Math.max(0, num(input.monthlySip));
    const months = Math.max(0, Math.floor(num(input.months)));
    const i = monthlyRate(input.annualRate);
    const result = simulateSip(corpus, monthlySip, months, i);
    return {
      futureValue: roundMoney(result.balance),
      invested: roundMoney(result.invested),
      growth: roundMoney(result.balance - result.invested),
      schedule: result.rows
    };
  }

  function sipRequired(input) {
    input = input || {};
    const target = Math.max(0, num(input.target));
    const corpus = Math.max(0, num(input.corpus));
    const months = Math.max(0, Math.floor(num(input.months)));
    const i = monthlyRate(input.annualRate);

    if (target <= corpus) {
      return { monthlySip: 0, invested: roundMoney(corpus), growth: 0, achievable: true };
    }
    if (months === 0) {
      // No time to contribute: this is a lump-sum requirement, not a SIP that
      // can be reported as achievable.
      return {
        monthlySip: 0,
        invested: roundMoney(corpus),
        growth: 0,
        achievable: false,
        reason: 'lump-sum-required',
        lumpSumRequired: roundMoney(target - corpus)
      };
    }

    const grownCorpus = corpus * Math.pow(1 + i, months);
    const remaining = target - grownCorpus;
    if (remaining <= 0) {
      return { monthlySip: 0, invested: roundMoney(corpus), growth: 0, achievable: true };
    }

    const annuity = fvaf(i, months);
    if (!(annuity > 0)) {
      return {
        monthlySip: 0,
        invested: roundMoney(corpus),
        growth: 0,
        achievable: false,
        reason: 'invalid-rate',
        lumpSumRequired: roundMoney(target - corpus)
      };
    }
    // Round up to a payable rupee amount: a rounded-down SIP can display the
    // target as funded while actually falling short. Projections below use
    // this exact executed amount.
    const monthlySip = Math.ceil(remaining / annuity);
    const result = simulateSip(corpus, monthlySip, months, i);
    return {
      monthlySip,
      invested: roundMoney(result.invested),
      growth: roundMoney(result.balance - result.invested),
      achievable: true,
      schedule: result.rows
    };
  }

  const LIFESTYLE_MULT = { lean: 0.7, standard: 1, fat: 1.5 };

  function fire(input) {
    input = input || {};
    const currentAge = clamp(input.currentAge, 0, 100);
    const targetAge = clamp(input.targetAge != null ? input.targetAge : 50, currentAge, 100);
    const years = Math.max(0, targetAge - currentAge);
    const months = Math.round(years * 12);
    const inflation = Math.max(0, num(input.inflation || 6));
    const expectedReturn = num(input.expectedReturn != null ? input.expectedReturn : 11);
    const swr = clamp(input.swr != null ? input.swr : 4, 0.1, 20);
    const lifestyle = LIFESTYLE_MULT[input.lifestyle] ? input.lifestyle : 'standard';
    const monthlyExpenses = Math.max(0, num(input.monthlyExpenses));
    const currentCorpus = Math.max(0, num(input.currentCorpus));
    const partTimeMonthly = Math.max(0, num(input.partTimeIncome));
    const mult = LIFESTYLE_MULT[lifestyle];

    const inflationFactor = Math.pow(1 + inflation / 100, years);
    const grossAnnualAtTarget = monthlyExpenses * mult * 12 * inflationFactor;
    const partTimeAnnualAtTarget = partTimeMonthly * 12 * inflationFactor;
    const annualNeedAtTarget = Math.max(0, grossAnnualAtTarget - partTimeAnnualAtTarget);
    // The headline target excludes part-time income; Barista FIRE is the
    // reduced target shown separately when part-time income is entered.
    const targetAtRetirement = grossAnnualAtTarget / (swr / 100);
    const baristaNumber = annualNeedAtTarget / (swr / 100);
    const targetToday = targetAtRetirement / inflationFactor;
    const gap = Math.max(0, targetAtRetirement - currentCorpus);

    const sip = sipRequired({
      target: targetAtRetirement,
      corpus: currentCorpus,
      annualRate: expectedReturn,
      months
    });

    const coastNumber = expectedReturn > 0
      ? targetAtRetirement / Math.pow(1 + expectedReturn / 100, years)
      : targetAtRetirement;

    return {
      currentAge,
      targetAge,
      years,
      months,
      lifestyle,
      inflation,
      expectedReturn,
      swr,
      monthlyExpensesAtToday: roundMoney(monthlyExpenses * mult),
      monthlyExpensesAtTarget: roundMoney(monthlyExpenses * mult * inflationFactor),
      annualNeedAtTarget: roundMoney(annualNeedAtTarget),
      targetToday: roundMoney(targetToday),
      targetAtRetirement: roundMoney(targetAtRetirement),
      gap: roundMoney(gap),
      currentCorpus: roundMoney(currentCorpus),
      coastNumber: roundMoney(coastNumber),
      baristaNumber: roundMoney(baristaNumber),
      netTargetAtRetirement: roundMoney(baristaNumber),
      requiredMonthlySip: sip.monthlySip,
      achievable: sip.achievable,
      reason: sip.reason || null,
      lumpSumRequired: sip.lumpSumRequired || 0,
      // Recomputed from the executed (rounded-up) SIP, not the raw fraction.
      achievedAtRetirement: roundMoney(
        sipFV({
          corpus: currentCorpus,
          monthlySip: sip.monthlySip,
          annualRate: expectedReturn,
          months
        }).futureValue
      ),
      inputs: {
        currentAge,
        targetAge,
        monthlyExpenses,
        currentCorpus,
        inflation,
        expectedReturn,
        swr,
        lifestyle,
        partTimeIncome: partTimeMonthly
      }
    };
  }

  function cashflow(input) {
    input = input || {};
    const taxResult = input.taxResult || {};
    const grossMonthlyIncome = Math.max(0, num(input.grossMonthlyIncome));
    const netMonthly = num(taxResult.netMonthly) > 0
      ? num(taxResult.netMonthly)
      : grossMonthlyIncome - Math.max(0, num(taxResult.tax)) / 12;
    const expenses = Math.max(0, num(input.actualMonthlyExpenses));
    const emiOutflow = Math.max(0, num(input.emiOutflow));
    const desiredSavings = Math.max(0, num(input.desiredMonthlySavings));
    const actualSavings = netMonthly - expenses - emiOutflow;

    return {
      grossMonthlyIncome: roundMoney(grossMonthlyIncome),
      netMonthly: roundMoney(netMonthly),
      actualMonthlyExpenses: roundMoney(expenses),
      emiOutflow: roundMoney(emiOutflow),
      actualSavings: roundMoney(actualSavings),
      savingsCapacity: roundMoney(Math.max(0, actualSavings)),
      savingsRate: netMonthly > 0 ? (actualSavings / netMonthly) * 100 : 0,
      desiredMonthlySavings: roundMoney(desiredSavings),
      shortfall: roundMoney(Math.max(0, desiredSavings - actualSavings))
    };
  }

  const ALLOCATIONS = {
    conservative: {
      emergency: 20, taxSavings: 30, debtRepayment: 20, debtFunds: 20, equity: 10
    },
    regular: {
      emergency: 10, taxSavings: 25, debtRepayment: 15, debtFunds: 15, equity: 35
    },
    aggressive: {
      emergency: 5, taxSavings: 15, debtRepayment: 10, debtFunds: 15, equity: 55
    }
  };

  const BUCKET_META = {
    emergency: {
      instrument: 'Emergency fund',
      rationale: 'Liquid buffer for unexpected expenses',
      taxNote: 'Usually a savings account or liquid fund'
    },
    taxSavings: {
      instrument: 'Tax-efficient savings',
      rationale: 'Use available deductions before other investing',
      taxNote: 'EPF / PPF / NPS / ELSS, subject to limits'
    },
    debtRepayment: {
      instrument: 'Extra debt repayment',
      rationale: 'Reduce high-interest obligations faster',
      taxNote: 'Home-loan principal/interest rules vary by regime'
    },
    debtFunds: {
      instrument: 'Debt allocation',
      rationale: 'Stable component for shorter goals',
      taxNote: 'Tax treatment depends on holding period and fund type'
    },
    equity: {
      instrument: 'Equity allocation',
      rationale: 'Long-term growth component',
      taxNote: 'Tax treatment depends on holding period and instrument'
    }
  };

  function allocation(input) {
    input = input || {};
    const profile = ALLOCATIONS[input.riskProfile] ? input.riskProfile : 'regular';
    const weights = ALLOCATIONS[profile];
    const total = Math.max(0, num(input.monthlyAmount));
    const holdings = Array.isArray(input.holdings) ? input.holdings : [];
    const usedTaxSavings = holdings.some((h) =>
      ['epf', 'ppf', 'nps', 'elss'].includes(String(h.type || '').toLowerCase())
    );

    const ladder = Object.keys(weights).map((key) => {
      let weight = weights[key];
      if (key === 'taxSavings' && usedTaxSavings) weight = Math.max(0, weight - 10);
      const meta = BUCKET_META[key];
      return {
        bucket: key,
        instrument: meta.instrument,
        rationale: meta.rationale,
        taxNote: meta.taxNote,
        weight,
        monthlyAmount: roundMoney(total * weight / 100)
      };
    });

    return {
      riskProfile: profile,
      totalMonthly: roundMoney(total),
      ladder,
      cap: 'illustrative',
      disclaimer: 'Illustrative allocation for planning only. Not personal financial or tax advice.'
    };
  }

  const MONEY_BANDS = [
    10000, 25000, 50000, 100000, 250000, 500000,
    1000000, 2500000, 5000000, 10000000, 25000000
  ];

  function compactMoney(n) {
    n = Math.round(Math.abs(num(n)));
    if (n >= 10000000) return (n / 10000000).toFixed(1).replace(/\.0$/, '') + 'Cr';
    if (n >= 100000) return (n / 100000).toFixed(1).replace(/\.0$/, '') + 'L';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(n);
  }

  function bandMoney(value) {
    const n = Math.max(0, num(value));
    let lower = 0;
    for (const upper of MONEY_BANDS) {
      if (n < upper) return lower === 0
        ? '₹0-₹' + compactMoney(upper)
        : '₹' + compactMoney(lower) + '-₹' + compactMoney(upper);
      lower = upper;
    }
    return '₹' + compactMoney(lower) + '+';
  }

  function bandPercent(value) {
    const n = num(value);
    const bands = [0, 10, 20, 30, 40, 50, 75, 100];
    for (let i = 0; i < bands.length - 1; i++) {
      if (n < bands[i + 1]) return bands[i] + '-' + bands[i + 1] + '%';
    }
    return '100%+';
  }

  function bandAge(value) {
    const age = clamp(value, 0, 100);
    const bands = [18, 25, 35, 45, 55, 65, 75];
    for (let i = 0; i < bands.length - 1; i++) {
      if (age < bands[i + 1]) return bands[i] + '-' + (bands[i + 1] - 1);
    }
    return '75+';
  }

  function bandCount(value) {
    const n = Math.max(0, Math.floor(num(value)));
    if (n === 0) return '0';
    if (n < 10) return '1-9';
    if (n < 50) return '10-49';
    if (n < 100) return '50-99';
    if (n < 500) return '100-499';
    return '500+';
  }

  const VMFinance = {
    rulesets: RULESETS,
    get activeRuleset() { return activeRulesetId; },
    setRuleset(id) { getRuleset(id); activeRulesetId = id; },
    getRuleset,
    validRate,
    tax,
    emi,
    sipFV,
    sipRequired,
    fire,
    cashflow,
    allocation,
    bandMoney,
    bandPercent,
    bandAge,
    bandCount,
    compactMoney
  };

  window.VMFinance = VMFinance;
})();
