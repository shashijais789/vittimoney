// dashboard-plan.js — income-driven snapshot, FIRE plan and local consent UI.
// Kept separate from the existing ledger script so account/transaction CRUD
// stays unchanged while the holistic dashboard is introduced.

(async function () {
  'use strict';

  const ready = await window.AppReady;
  if (ready !== true) return;

  const $ = (id) => document.getElementById(id);
  const symbol = () => (window.VittiCurrency ? window.VittiCurrency.symbol : '₹');

  function money(n) {
    if (n == null || isNaN(n)) n = 0;
    const neg = n < 0;
    const abs = Math.abs(n);
    const [intPart, decPart] = abs.toFixed(0).split('.');
    const last3 = intPart.slice(-3);
    const rest = intPart.slice(0, -3);
    let out = symbol();
    if (rest) out += rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
    else out += last3;
    return (neg ? '−' : '') + out;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function monthKey(date) {
    const d = date || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function loanEmi(loan) {
    if (loan.monthlyEmi != null) return Number(loan.monthlyEmi) || 0;
    if (loan.emi != null) return Number(loan.emi) || 0;
    const principal = Number(loan.principal || loan.amount || 0) || 0;
    const annualRate = Number(loan.rate || loan.interestRate || loan.apr || 0) || 0;
    const years = Number(loan.years || 0) || 0;
    const months = Number(loan.months || loan.tenureMonths || years * 12 || 0) || 0;
    if (!principal || !months) return 0;
    return window.VMFinance.emi({ principal, annualRate, months }).monthlyEmi;
  }

  let state = {
    editing: false,
    snapshot: null,
    goal: null,
    holdings: [],
    loans: [],
    runs: [],
    sips: []
  };

  async function wireConsent() {
    const card = $('insightsCard');
    if (!card) return;
    card.style.display = '';
    const toggle = $('insightsToggle');
    const status = $('insightsStatus');
    const consent = await window.Analytics.getConsent();

    function setStatus(enabled) {
      status.textContent = enabled
        ? 'On. Anonymous insights are stored in this browser only. Nothing is uploaded.'
        : 'Off. No insights are stored.';
    }

    toggle.checked = !!consent.enabled;
    setStatus(consent.enabled);

    toggle.addEventListener('change', async () => {
      await window.Analytics.setLocalConsent(toggle.checked);
      setStatus(toggle.checked);
    });

    $('clearInsightsBtn').addEventListener('click', async () => {
      if (!confirm('Delete all anonymous insights stored on this device?')) return;
      await window.Analytics.clear();
      toggle.checked = false;
      setStatus(false);
    });
  }

  async function load() {
    const [snapshots, goals, holdings, loans, runs, sips] = await Promise.all([
      window.DataProvider.listSnapshots(),
      window.DataProvider.listGoals(),
      window.DataProvider.listHoldings(),
      window.DataProvider.listLoans(),
      window.DataProvider.listRuns(),
      window.DataProvider.listSips()
    ]);

    state.snapshot = snapshots[0] || null;
    state.goal = goals.find((g) => g.kind === 'fire') || null;
    state.holdings = holdings;
    state.loans = loans;
    state.runs = runs;
    state.sips = sips;

    if (!state.snapshot) {
      $('planSetup').style.display = '';
      $('planSummary').style.display = 'none';
      $('planSetupTitle').textContent = 'Set up your money snapshot';
      state.editing = false;
      return;
    }

    render();
  }

  function derive() {
    const inputs = state.snapshot.inputs || {};
    const goal = state.goal || {};
    const finance = window.VMFinance;
    const emiOutflow = state.loans.reduce((sum, l) => sum + loanEmi(l), 0);

    const tax = finance.tax({
      annualIncome: (Number(inputs.income) || 0) * 12,
      salaried: inputs.salaried !== false,
      deductions: inputs.deductions || {},
      regime: 'auto'
    });

    const fire = finance.fire({
      currentAge: Number(inputs.age) || 30,
      targetAge: Number(inputs.targetAge || goal.targetAge) || 50,
      monthlyExpenses: Number(inputs.expenses) || 0,
      currentCorpus: Number(inputs.corpus) || 0,
      inflation: Number(goal.inflation != null ? goal.inflation : 6),
      expectedReturn: Number(goal.expectedReturn != null ? goal.expectedReturn : 11),
      swr: Number(goal.swr != null ? goal.swr : 4),
      lifestyle: goal.lifestyle || 'standard',
      partTimeIncome: Number(goal.partTimeIncome) || 0
    });

    const cash = finance.cashflow({
      grossMonthlyIncome: Number(inputs.income) || 0,
      taxResult: tax,
      actualMonthlyExpenses: Number(inputs.expenses) || 0,
      emiOutflow,
      desiredMonthlySavings: Number(inputs.desiredMonthlySavings) > 0
        ? Number(inputs.desiredMonthlySavings)
        : fire.requiredMonthlySip
    });

    const allocation = finance.allocation({
      monthlyAmount: cash.savingsCapacity,
      riskProfile: goal.riskProfile || inputs.riskProfile || 'regular',
      holdings: state.holdings
    });

    return { tax, fire, cash, allocation, emiOutflow };
  }

  function render() {
    if (!state.snapshot) return;
    const inputs = state.snapshot.inputs || {};
    const goal = state.goal || {};
    const { tax, fire, cash, allocation } = derive();

    $('planSetup').style.display = 'none';
    $('planSummary').style.display = '';

    $('planRuleset').textContent = tax.ruleset + ' · ' + (tax.status || 'estimated');
    $('planNetMonthly').textContent = money(cash.netMonthly);
    $('planTax').textContent = money(tax.tax);
    $('planSavings').textContent = money(cash.savingsCapacity);
    $('planSavingsRate').textContent =
      'Based on income, estimated tax, expenses' +
      (cash.emiOutflow > 0 ? ' and ' + money(cash.emiOutflow) + '/mo of EMIs' : '') +
      '. Savings rate: ' + cash.savingsRate.toFixed(1) + '%.';

    const targetAge = Number(inputs.targetAge || goal.targetAge) || 50;
    $('planFireAge').textContent = 'Target age ' + targetAge;
    $('planFireTarget').textContent = money(fire.targetAtRetirement);
    $('planFireGap').textContent = money(fire.gap);
    $('planFireSip').textContent = money(fire.requiredMonthlySip) + '/mo';

    const gapEl = $('planGap');
    const savingsShortfall = Math.max(0, cash.desiredMonthlySavings - cash.actualSavings);
    const plannedSip = state.sips.find((s) => Number(s.amount) > 0);
    gapEl.innerHTML = `
      <div class="runs-row">
        <div>
          <strong>Monthly saving</strong>
          <span>Desired ${money(cash.desiredMonthlySavings)} · Actual ${money(cash.actualSavings)}</span>
        </div>
        <span class="ladder-value ${savingsShortfall > 0 ? 'negative' : 'positive'}">
          ${savingsShortfall > 0 ? '−' + money(savingsShortfall) : 'On track'}
        </span>
      </div>
      <div class="runs-row">
        <div>
          <strong>FIRE corpus</strong>
          <span>Target ${money(fire.targetAtRetirement)} · Current ${money(fire.currentCorpus)}</span>
        </div>
        <span class="ladder-value">${money(fire.gap)} to go</span>
      </div>
      ${plannedSip ? `
      <div class="runs-row">
        <div>
          <strong>Planned SIP</strong>
          <span>${escapeHtml(plannedSip.source || 'Calculator')} · monthly</span>
        </div>
        <span class="ladder-value">${money(plannedSip.amount)}</span>
      </div>` : ''}
    `;

    const allocationEl = $('planAllocation');
    if (!allocation.ladder.length) {
      allocationEl.innerHTML = '<p class="empty-state">No allocation yet.</p>';
    } else {
      allocationEl.innerHTML = allocation.ladder.map((row) => `
        <div class="ladder-row">
          <div class="ladder-label">
            <strong>${escapeHtml(row.instrument)}</strong>
            <span>${escapeHtml(row.rationale)} · ${escapeHtml(row.taxNote)}</span>
          </div>
          <div class="ladder-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, row.weight))}%"></i></div>
          <span class="ladder-value">${money(row.monthlyAmount)}<small>${row.weight}%</small></span>
        </div>
      `).join('');
    }

    const runsEl = $('planRuns');
    if (!state.runs.length) {
      runsEl.innerHTML = '<p class="empty-state">No saved runs yet. Calculators will appear here.</p>';
    } else {
      runsEl.innerHTML = state.runs.slice(0, 6).map((run) => {
        const output = run.outputs || {};
        const headline = output.total != null ? output.total
          : output.tax != null ? output.tax
          : output.targetAtRetirement != null ? output.targetAtRetirement
          : output.futureValue != null ? output.futureValue
          : null;
        const when = String(run.createdAt || '').slice(0, 10);
        return `
          <div class="runs-row">
            <div>
              <strong>${escapeHtml(run.tool || 'Calculator')}</strong>
              <span>${escapeHtml(when)}${run.ruleset ? ' · ' + escapeHtml(run.ruleset) : ''}</span>
            </div>
            <span class="ladder-value">${headline != null ? money(headline) : 'Saved'}</span>
          </div>`;
      }).join('');
    }
  }

  function showEdit() {
    if (!state.snapshot) return;
    const inputs = state.snapshot.inputs || {};
    const goal = state.goal || {};
    $('planSetup').style.display = '';
    $('planSetupTitle').textContent = 'Edit your financial plan';
    $('setupIncome').value = inputs.income || '';
    $('setupAge').value = inputs.age || '';
    $('setupExpenses').value = inputs.expenses || '';
    $('setupCorpus').value = inputs.corpus || 0;
    $('setupTargetAge').value = inputs.targetAge || goal.targetAge || 50;
    $('setupRisk').value = goal.riskProfile || inputs.riskProfile || 'regular';
    state.editing = true;
    $('setupIncome').focus();
  }

  async function saveSetup(event) {
    event.preventDefault();
    const err = $('planSetupError');
    err.textContent = '';

    const income = Number($('setupIncome').value);
    const age = Number($('setupAge').value);
    const expenses = Number($('setupExpenses').value);
    const corpus = Number($('setupCorpus').value) || 0;
    const targetAge = Number($('setupTargetAge').value) || 50;
    const riskProfile = $('setupRisk').value;

    if (!income || income <= 0) { err.textContent = 'Enter your gross monthly income.'; $('setupIncome').focus(); return; }
    if (!age || age < 18 || age > 100) { err.textContent = 'Enter a valid current age.'; $('setupAge').focus(); return; }
    if (expenses < 0) { err.textContent = 'Expenses cannot be negative.'; $('setupExpenses').focus(); return; }
    if (targetAge < age) { err.textContent = 'Target age cannot be lower than current age.'; $('setupTargetAge').focus(); return; }

    const goalData = {
      kind: 'fire',
      name: 'FIRE goal',
      targetAge,
      inflation: 6,
      expectedReturn: 11,
      swr: 4,
      lifestyle: 'standard',
      partTimeIncome: 0,
      riskProfile
    };

    let goal = state.goal;
    if (goal) {
      Object.assign(goal, goalData);
      await window.DataProvider.saveGoal(goal);
    } else {
      goal = await window.DataProvider.saveGoal(goalData);
    }

    const baseInputs = (state.snapshot && state.editing && state.snapshot.inputs) || {};
    const snapshot = {
      month: monthKey(),
      ruleset: window.VMFinance.activeRuleset,
      fireGoalId: goal.id,
      inputs: Object.assign({}, baseInputs, {
        income, age, expenses, corpus, targetAge, riskProfile,
        salaried: baseInputs.salaried !== false,
        deductions: baseInputs.deductions || {}
      })
    };

    if (state.editing && state.snapshot) {
      await window.DataProvider.deleteSnapshot(state.snapshot.id);
    }
    await window.DataProvider.saveSnapshot(snapshot);

    const derived = deriveWith(snapshot.inputs, goal);
    await window.Analytics.capture('finance_snapshot', {
      ageBand: window.VMFinance.bandAge(age),
      incomeBand: window.VMFinance.bandMoney(income * 12),
      taxRegime: derived.tax.regime,
      taxBand: window.VMFinance.bandMoney(derived.tax.tax / 12),
      savingsRateBand: window.VMFinance.bandPercent(derived.cash.savingsRate),
      fireTargetBand: window.VMFinance.bandMoney(derived.fire.targetAtRetirement),
      fireGapBand: window.VMFinance.bandMoney(derived.fire.gap),
      riskProfile,
      ruleset: window.VMFinance.activeRuleset
    });

    state.editing = false;
    await load();
  }

  function deriveWith(inputs, goal) {
    const finance = window.VMFinance;
    const emiOutflow = state.loans.reduce((sum, l) => sum + loanEmi(l), 0);
    const tax = finance.tax({
      annualIncome: (Number(inputs.income) || 0) * 12,
      salaried: inputs.salaried !== false,
      deductions: inputs.deductions || {},
      regime: 'auto'
    });
    const fire = finance.fire({
      currentAge: Number(inputs.age) || 30,
      targetAge: Number(inputs.targetAge || goal.targetAge) || 50,
      monthlyExpenses: Number(inputs.expenses) || 0,
      currentCorpus: Number(inputs.corpus) || 0,
      inflation: Number(goal.inflation != null ? goal.inflation : 6),
      expectedReturn: Number(goal.expectedReturn != null ? goal.expectedReturn : 11),
      swr: Number(goal.swr != null ? goal.swr : 4),
      lifestyle: goal.lifestyle || 'standard',
      partTimeIncome: Number(goal.partTimeIncome) || 0
    });
    const cash = finance.cashflow({
      grossMonthlyIncome: Number(inputs.income) || 0,
      taxResult: tax,
      actualMonthlyExpenses: Number(inputs.expenses) || 0,
      emiOutflow,
      desiredMonthlySavings: Number(inputs.desiredMonthlySavings) > 0
        ? Number(inputs.desiredMonthlySavings)
        : fire.requiredMonthlySip
    });
    const allocation = finance.allocation({
      monthlyAmount: cash.savingsCapacity,
      riskProfile: goal.riskProfile || inputs.riskProfile || 'regular',
      holdings: state.holdings
    });
    return { tax, fire, cash, allocation };
  }

  $('planSetupForm').addEventListener('submit', saveSetup);
  $('editFireBtn').addEventListener('click', showEdit);

  await wireConsent();
  await load();
})();
