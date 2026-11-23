// plan.js — baseline plan defaults shared by signup onboarding and dashboard edits.
// Pure data helpers plus DataProvider writes; no DOM and no network.

(function () {
  'use strict';

  const DEFAULTS = Object.freeze({
    corpus: 0,
    targetAge: 60,
    riskProfile: 'conservative',
    salaried: true,
    inflation: 6,
    expectedReturn: 8,
    swr: 4,
    lifestyle: 'standard',
    partTimeIncome: 0
  });

  function ageFromDob(dob) {
    if (!dob) return NaN;
    const parts = String(dob).split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return NaN;
    const birth = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(birth.getTime())) return NaN;
    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const beforeBirthday = now.getMonth() < birth.getMonth() ||
      (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate());
    if (beforeBirthday) age -= 1;
    return age;
  }

  function monthlyIncome(amount, period) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return 0;
    return period === 'annual' ? n / 12 : n;
  }

  function validate(values) {
    const income = Number(values.income);
    const expenses = Number(values.expenses);
    const age = ageFromDob(values.dob);

    if (!Number.isFinite(income) || income <= 0) {
      throw new Error('Enter your gross income.');
    }
    if (values.period !== 'monthly' && values.period !== 'annual') {
      throw new Error('Choose whether your income is monthly or annual.');
    }
    if (!Number.isFinite(age) || age < 18 || age > 100) {
      throw new Error('Enter a valid date of birth (age 18–100).');
    }
    if (!Number.isFinite(expenses) || expenses < 0) {
      throw new Error('Monthly expenses cannot be negative.');
    }
    return { income, expenses, age };
  }

  function monthKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  async function capture(inputs, goal) {
    if (!window.Analytics || !window.VMFinance) return;
    const finance = window.VMFinance;
    const tax = finance.tax({
      annualIncome: inputs.income * 12,
      salaried: inputs.salaried !== false,
      deductions: inputs.deductions || {},
      regime: 'auto'
    });
    const fire = finance.fire({
      currentAge: inputs.age,
      targetAge: inputs.targetAge || goal.targetAge,
      monthlyExpenses: inputs.expenses,
      currentCorpus: inputs.corpus || 0,
      inflation: goal.inflation,
      expectedReturn: goal.expectedReturn,
      swr: goal.swr,
      lifestyle: goal.lifestyle,
      partTimeIncome: goal.partTimeIncome || 0
    });
    const cash = finance.cashflow({
      grossMonthlyIncome: inputs.income,
      taxResult: tax,
      actualMonthlyExpenses: inputs.expenses,
      emiOutflow: 0,
      desiredMonthlySavings: fire.requiredMonthlySip
    });

    await window.Analytics.capture('finance_snapshot', {
      ageBand: finance.bandAge(inputs.age),
      incomeBand: finance.bandMoney(inputs.income * 12),
      taxRegime: tax.regime,
      taxBand: finance.bandMoney(tax.tax / 12),
      savingsRateBand: finance.bandPercent(cash.savingsRate),
      fireTargetBand: finance.bandMoney(fire.targetAtRetirement),
      fireGapBand: finance.bandMoney(fire.gap),
      riskProfile: inputs.riskProfile,
      ruleset: finance.activeRuleset
    });
  }

  async function saveBaseline(values) {
    if (!window.DataProvider) throw new Error('Plan storage is not ready.');
    const checked = validate(values);
    const income = Math.round(monthlyIncome(checked.income, values.period));
    const age = checked.age;
    const expenses = Math.round(checked.expenses);

    const goals = await window.DataProvider.listGoals();
    let goal = goals.find((g) => g.kind === 'fire') || null;
    const goalData = {
      kind: 'fire',
      name: 'FIRE goal',
      targetAge: DEFAULTS.targetAge,
      inflation: DEFAULTS.inflation,
      expectedReturn: DEFAULTS.expectedReturn,
      swr: DEFAULTS.swr,
      lifestyle: DEFAULTS.lifestyle,
      partTimeIncome: DEFAULTS.partTimeIncome,
      riskProfile: DEFAULTS.riskProfile
    };
    if (goal) {
      Object.assign(goal, goalData);
      await window.DataProvider.saveGoal(goal);
    } else {
      goal = await window.DataProvider.saveGoal(goalData);
    }

    const existing = await window.DataProvider.getLatestSnapshot();
    const inputs = Object.assign({}, existing && existing.inputs, {
      income,
      grossIncome: Math.round(checked.income),
      incomePeriod: values.period,
      dob: values.dob,
      age,
      expenses,
      corpus: DEFAULTS.corpus,
      targetAge: DEFAULTS.targetAge,
      riskProfile: DEFAULTS.riskProfile,
      salaried: DEFAULTS.salaried,
      deductions: (existing && existing.inputs && existing.inputs.deductions) || {}
    });

    const snapshots = await window.DataProvider.listSnapshots();
    for (const snapshot of snapshots) {
      await window.DataProvider.deleteSnapshot(snapshot.id);
    }
    const saved = await window.DataProvider.saveSnapshot({
      month: monthKey(),
      ruleset: window.VMFinance ? window.VMFinance.activeRuleset : 'FY2026_27',
      fireGoalId: goal.id,
      inputs
    });

    await capture(inputs, goal);
    return { snapshot: saved, goal, inputs };
  }

  window.VMPlan = {
    DEFAULTS,
    ageFromDob,
    monthlyIncome,
    validate,
    saveBaseline
  };
})();
