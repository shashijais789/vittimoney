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

  function localDateString(date) {
    const d = date || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function yearsAgoDate(years) {
    const d = new Date();
    d.setFullYear(d.getFullYear() - years);
    return localDateString(d);
  }

  function ageFromDob(dob) {
    if (!dob) return NaN;
    const value = String(dob);
    const parts = value.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return NaN;
    const [year, month, day] = parts;
    const canonical = year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    if (value !== canonical) return NaN;
    const birth = new Date(year, month - 1, day);
    if (isNaN(birth.getTime()) || birth.getFullYear() !== year ||
        birth.getMonth() !== month - 1 || birth.getDate() !== day) return NaN;
    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const beforeBirthday = now.getMonth() < birth.getMonth() ||
      (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate());
    if (beforeBirthday) age -= 1;
    return age;
  }

  // Converts a value typed into an income form into the canonical monthly
  // figure. Called once at save time; consumers of a saved snapshot must not
  // convert again.
  function monthlyIncome(amount, period) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return 0;
    return period === 'annual' ? n / 12 : n;
  }

  // Every saved snapshot stores `income` as a monthly amount. `grossIncome`
  // and `incomePeriod` are metadata for the edit form's prefill only.
  function savedMonthlyIncome(inputs) {
    const n = Number((inputs || {}).income);
    return Number.isFinite(n) ? n : 0;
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

    const existing = await window.DataProvider.getLatestSnapshot();
    const baseInputs = (existing && existing.inputs) || {};

    // Prefer the goal linked from the snapshot. Calculators can create more
    // than one goal, so "first FIRE goal" is only a fallback.
    const goals = await window.DataProvider.listGoals();
    let goal = null;
    if (existing && existing.fireGoalId) {
      goal = goals.find((g) => g.id === existing.fireGoalId && g.kind === 'fire') || null;
    }
    if (!goal) goal = goals.find((g) => g.kind === 'fire') || null;

    // Defaults are for brand-new plans only. Editing the snapshot must not
    // erase target age, risk, corpus or assumptions set by a calculator.
    const goalData = Object.assign({ kind: 'fire', name: 'FIRE goal' }, DEFAULTS, goal || {});
    if (goal) {
      Object.assign(goal, goalData);
      await window.DataProvider.saveGoal(goal);
    } else {
      goal = await window.DataProvider.saveGoal(goalData);
    }

    const inputs = Object.assign({}, baseInputs, {
      // Canonical contract: `income` is monthly from here on. The amount the
      // user typed (and its period) is kept only so the edit form can prefill
      // the same field; overview and plan summaries read `income` directly.
      income,
      grossIncome: Math.round(checked.income),
      incomePeriod: values.period,
      dob: values.dob,
      age,
      expenses,
      fireGoalId: goal.id,
      deductions: baseInputs.deductions || {}
    });
    if (inputs.corpus == null) inputs.corpus = DEFAULTS.corpus;
    if (inputs.targetAge == null) inputs.targetAge = goal.targetAge;
    if (inputs.riskProfile == null) inputs.riskProfile = goal.riskProfile || DEFAULTS.riskProfile;
    if (inputs.salaried == null) inputs.salaried = DEFAULTS.salaried;

    // A baseline edit replaces the current snapshot, not the user's history.
    // Write the replacement first: deleting the old baseline up front would
    // leave the plan with no snapshot if the save failed.
    const saved = await window.DataProvider.saveSnapshot({
      kind: 'baseline',
      month: monthKey(),
      ruleset: window.VMFinance ? window.VMFinance.activeRuleset : 'FY2026_27',
      fireGoalId: goal.id,
      inputs
    });
    if (existing && existing.id && existing.id !== saved.id) {
      try {
        await window.DataProvider.deleteSnapshot(existing.id);
      } catch (e) {
        // The new baseline is already durable; a stale copy is preferable to
        // losing the edit entirely.
        console.warn('Could not remove the previous baseline:', e.message);
      }
    }

    // Insights are best-effort: a storage error must not make a saved plan
    // look unsaved to the user.
    try {
      await capture(inputs, goal);
    } catch (e) {
      console.warn('Could not record local insight:', e.message);
    }
    return { snapshot: saved, goal, inputs };
  }

  window.VMPlan = {
    DEFAULTS,
    localDateString,
    yearsAgoDate,
    ageFromDob,
    monthlyIncome,
    savedMonthlyIncome,
    validate,
    saveBaseline
  };
})();
