// dashboard-plan.js — income-driven snapshot and FIRE plan.
// Kept separate from the existing ledger script so account/transaction CRUD
// stays unchanged while the holistic dashboard is introduced. Insight consent
// is collected at signup and managed from the privacy page.

(async function () {
  'use strict';

  const ready = await window.AppReady;
  if (ready !== true) return;

  const $ = (id) => document.getElementById(id);
  const symbol = () => '₹';

  function money(n) {
    if (window.VittiCurrency) return window.VittiCurrency.formatINR(n, { digits: 0 });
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

  function prettyDate(value) {
    const parts = String(value || '').split('-');
    if (parts.length !== 3 || parts.some((part) => !Number(part))) return value || '—';
    const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString('default', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function snapshotRow(label, value, className) {
    return '<div class="dash-mini snapshot-row"><dt class="dash-mini-label">'
      + escapeHtml(label) + '</dt><dd class="dash-mini-val'
      + (className ? ' ' + className : '') + '">' + value + '</dd></div>';
  }

  function setDobLimits() {
    const dob = $('setupDob');
    if (!dob) return;
    if (window.VMPlan) {
      dob.max = window.VMPlan.localDateString(new Date());
      dob.min = window.VMPlan.yearsAgoDate(100);
    }
  }

  function updateSuffixes() {
    const symbolText = symbol();
    document.querySelectorAll('#planSetup [data-suffix]').forEach((el) => {
      el.dataset.suffix = symbolText;
    });
  }

  // The summary is revealed after unlock, which can move anchor targets down
  // after the browser's initial hash scroll. Re-run it once our UI is rendered.
  function scrollToHash() {
    if (!window.location.hash) return;
    let id;
    try { id = decodeURIComponent(window.location.hash.slice(1)); } catch (e) { return; }
    requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (target) target.scrollIntoView({ block: 'start' });
    });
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
    sips: []
  };

  async function load() {
    const [snapshots, goals, holdings, loans, sips] = await Promise.all([
      window.DataProvider.listBaselineSnapshots(),
      window.DataProvider.listGoals(),
      window.DataProvider.listHoldings(),
      window.DataProvider.listLoans(),
      window.DataProvider.listSips()
    ]);

    state.snapshot = snapshots[0] || null;
    const linkedGoal = state.snapshot && state.snapshot.fireGoalId
      ? goals.find((g) => g.id === state.snapshot.fireGoalId && g.kind === 'fire')
      : null;
    state.goal = linkedGoal || goals.find((g) => g.kind === 'fire') || null;
    state.holdings = holdings;
    state.loans = loans;
    state.sips = sips;

    // The card stays in the DOM so Plan-menu anchors always have a target.
    // With a snapshot it is a compact summary; editing happens in an overlay.
    // With no snapshot the form is expanded inline as first-run guidance.
    $('planSetup').style.display = '';
    setDobLimits();
    updateSuffixes();
    if (!state.snapshot) state.editing = false;

    if (state.snapshot) {
      const inputs = state.snapshot.inputs || {};
      $('planSetupTitle').textContent = 'Money snapshot';
      // Saved snapshots already hold a monthly figure; incomePeriod is kept
      // only for the edit form. Dividing here would halve annual onboarding.
      const monthly = window.VMPlan
        ? window.VMPlan.savedMonthlyIncome(inputs)
        : (Number(inputs.income) || 0);
      const expenses = Number(inputs.expenses) || 0;
      const age = window.VMPlan ? window.VMPlan.ageFromDob(inputs.dob) : NaN;
      const dobValue = escapeHtml(prettyDate(inputs.dob))
        + (Number.isFinite(age) ? ' · ' + age + ' yrs' : '');
      $('planSetupHint').hidden = true;
      $('planSetupSummary').hidden = false;
      // "Left over" uses the same engine as Savings capacity (after estimated
      // tax and saved loan EMIs), so the two never disagree on one screen.
      let leftOver = monthly - expenses;
      let leftLabel = 'Left over / month';
      try {
        if (window.VMFinance) {
          leftOver = derive().cash.actualSavings;
          leftLabel = 'Left after tax & EMIs';
        }
      } catch (e) { /* keep the simple figure */ }
      $('planSetupSummary').innerHTML = [
        snapshotRow('Income / month', money(monthly) + ' <small class="snapshot-note">gross</small>'),
        snapshotRow('Expenses / month', money(expenses)),
        snapshotRow(leftLabel, money(leftOver), leftOver >= 0 ? 'positive' : 'negative'),
        snapshotRow('Date of birth', dobValue)
      ].join('');
    } else {
      $('planSetupTitle').textContent = 'Money snapshot';
      $('planSetupHint').textContent = 'Add your income, expenses and date of birth to unlock your plan.';
      $('planSetupHint').hidden = false;
      $('planSetupSummary').hidden = true;
      $('planSetupSummary').innerHTML = '';
    }

    // Do not yank the form out from under an open overlay (e.g. a holdings
    // change firing while the user is editing).
    const inOverlay = state.editing || (window.VMModal && window.VMModal.isOpen());
    if (!inOverlay) setSetupBodyVisible(!state.snapshot);

    render();
    scrollToHash();
  }

  // Recorded investments count toward the FIRE corpus; a larger corpus typed
  // into the money snapshot is kept. Mirrors VMOverviewMath.fireCorpus.
  function fireCorpus(inputs, holdings) {
    const typed = Number(inputs && inputs.corpus) || 0;
    const recorded = (Array.isArray(holdings) ? holdings : []).reduce((sum, h) => {
      const current = Number(h && h.currentValue) || 0;
      return sum + (current > 0 ? current : Math.max(0, Number(h && h.invested) || 0));
    }, 0);
    return Math.max(typed, recorded);
  }

  function derive() {
    const inputs = state.snapshot.inputs || {};
    const goal = state.goal || {};
    const finance = window.VMFinance;
    const emiOutflow = state.loans.reduce((sum, l) => sum + loanEmi(l), 0);

    const monthlyIncome = window.VMPlan
      ? window.VMPlan.savedMonthlyIncome(inputs)
      : (Number(inputs.income) || 0);
    const tax = finance.tax({
      annualIncome: monthlyIncome * 12,
      salaried: inputs.salaried !== false,
      deductions: inputs.deductions || {},
      regime: 'auto'
    });

    const derivedAge = window.VMPlan && inputs.dob ? window.VMPlan.ageFromDob(inputs.dob) : NaN;
    const fire = finance.fire({
      currentAge: Number.isFinite(derivedAge) ? derivedAge : (Number(inputs.age) || 30),
      targetAge: Number(inputs.targetAge || goal.targetAge) || 60,
      monthlyExpenses: Number(inputs.expenses) || 0,
      currentCorpus: fireCorpus(inputs, state.holdings),
      inflation: Number(goal.inflation != null ? goal.inflation : 6),
      expectedReturn: Number(goal.expectedReturn != null ? goal.expectedReturn : 8),
      swr: Number(goal.swr != null ? goal.swr : 4),
      lifestyle: goal.lifestyle || 'standard',
      partTimeIncome: Number(goal.partTimeIncome) || 0
    });

    const cash = finance.cashflow({
      grossMonthlyIncome: monthlyIncome,
      taxResult: tax,
      actualMonthlyExpenses: Number(inputs.expenses) || 0,
      emiOutflow,
      desiredMonthlySavings: Number(inputs.desiredMonthlySavings) > 0
        ? Number(inputs.desiredMonthlySavings)
        : fire.requiredMonthlySip
    });

    return { tax, fire, cash, emiOutflow };
  }

  function render() {
    updateSuffixes();
    $('planSummary').style.display = '';
    // Planning dependency card: only useful until a snapshot exists. This
    // module owns its visibility; the screen filter uses its own attribute.
    const dependency = $('planDependency');
    if (dependency) {
      dependency.hidden = !!state.snapshot;
      dependency.style.display = state.snapshot ? 'none' : '';
    }
    if (!state.snapshot) {
      $('planRuleset').textContent = 'No snapshot yet';
      ['planNetMonthly', 'planTax', 'planSavings', 'planFireTarget', 'planFireGap', 'planFireSip'].forEach((id) => {
        $(id).textContent = '—';
      });
      $('planFireAge').textContent = 'No target yet';
      $('planSavingsRate').textContent = 'Add your income and expenses to unlock your plan.';
      $('planGap').innerHTML = '<p class="empty-state">Set up your snapshot to see your plan.</p>';
      return;
    }

    const inputs = state.snapshot.inputs || {};
    const goal = state.goal || {};
    const { tax, fire, cash } = derive();

    const rulesetName = tax.ruleset.replace(/^FY(\d{4})_(\d{2})$/, 'FY $1-$2');
    $('planRuleset').textContent = rulesetName + ' · ' + (tax.statusLabel || 'Estimated');
    $('planNetMonthly').textContent = money(cash.netMonthly);
    $('planTax').textContent = money(tax.tax);
    $('planSavings').textContent = money(cash.savingsCapacity);
    $('planSavingsRate').textContent =
      'Based on income, estimated tax, expenses' +
      (cash.emiOutflow > 0 ? ' and ' + money(cash.emiOutflow) + '/mo of EMIs' : '') +
      '. Savings rate: ' + cash.savingsRate.toFixed(1) + '%.';

    const targetAge = Number(inputs.targetAge || goal.targetAge) || 60;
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
      <p class="dash-card-sub">Current corpus is your recorded investments (or the corpus in your money snapshot, if larger). Bank and cash balances are kept aside as your emergency fund.</p>
      ${plannedSip ? `
      <div class="runs-row">
        <div>
          <strong>Planned SIP</strong>
          <span>${escapeHtml(plannedSip.source || 'Calculator')} · monthly</span>
        </div>
        <span class="ladder-value">${money(plannedSip.amount)}</span>
      </div>` : ''}
    `;

    // Saved runs are rendered by account-tools.js so the dashboard and the
    // My tools hub share one actionable run list.
  }

  function setSetupBodyVisible(show) {
    const body = $('planSetupBody');
    // show = true means the form body is visible inline (expanded).
    body.hidden = !show;
    body.style.display = show ? 'block' : 'none';
    const editBtn = $('editSnapshotBtn');
    if (state.snapshot) {
      // Snapshot exists: keep collapsed inline, edit in modal.
      editBtn.hidden = false;
      const label = editBtn.querySelector('.pencil-label');
      if (label) label.textContent = 'Edit';
      editBtn.setAttribute('aria-label', 'Edit money snapshot');
      editBtn.setAttribute('title', 'Edit money snapshot');
    } else {
      // No snapshot: expanded inline, no modal needed for first setup.
      editBtn.hidden = true;
    }
    editBtn.setAttribute('aria-expanded', String(show));
    $('cancelSnapshotBtn').hidden = !show;
  }

  function collapseEdit() {
    state.editing = false;
    setSetupBodyVisible(false);
    $('planSetupError').textContent = '';
  }

  function showEdit() {
    const inputs = (state.snapshot && state.snapshot.inputs) || {};
    setDobLimits();
    $('setupIncomePeriod').value = inputs.incomePeriod || 'monthly';
    // Prefill the amount originally typed. Older snapshots without grossIncome
    // still store a monthly figure, so reconstruct the annual entry from it.
    const enteredIncome = inputs.grossIncome != null
      ? inputs.grossIncome
      : (inputs.incomePeriod === 'annual'
        ? (Number(inputs.income) || 0) * 12
        : (inputs.income || ''));
    $('setupIncome').value = enteredIncome;
    $('setupDob').value = inputs.dob || '';
    $('setupExpenses').value = inputs.expenses || '';
    $('planSetupError').textContent = '';
    state.editing = true;
    // The overlay reuses the inline body, so re-show the controls a previous
    // close collapsed. Without this a second open (from a dependent tool's
    // empty state) would render a form with no Cancel button.
    $('cancelSnapshotBtn').hidden = false;
    window.VMModal.open({
      title: state.snapshot ? 'Edit money snapshot' : 'Set up money snapshot',
      element: $('planSetupBody'),
      focus: '#setupIncome',
      onClose: collapseEdit
    });
  }

  async function saveSetup(event) {
    event.preventDefault();
    const err = $('planSetupError');
    err.textContent = '';
    const button = $('planSetupForm').querySelector('button[type="submit"]');

    if (!window.VMPlan) {
      err.textContent = 'Plan setup is not ready. Please reload the page.';
      return;
    }

    button.disabled = true;
    button.textContent = 'Saving...';
    try {
      await window.VMPlan.saveBaseline({
        income: $('setupIncome').value,
        period: $('setupIncomePeriod').value,
        dob: $('setupDob').value,
        expenses: $('setupExpenses').value
      });
      state.editing = false;
      button.disabled = false;
      button.textContent = 'Save snapshot';
      window.VMModal.close(true);
      await load();
    } catch (e) {
      err.textContent = e.message || 'Could not save your snapshot.';
      button.disabled = false;
      button.textContent = 'Save snapshot';
    }
  }

  $('planSetupForm').addEventListener('submit', saveSetup);
  $('editSnapshotBtn').addEventListener('click', showEdit);
  $('editFireBtn').addEventListener('click', showEdit);
  $('cancelSnapshotBtn').addEventListener('click', () => window.VMModal.close());
  // Settings links here with #planSetup. Open the editor after the shared
  // sections and screen filter have settled, instead of leaving the user at
  // a collapsed section behind a closed modal.
  function openFromHash() {
    if (location.hash === '#planSetup' && window.AppReady !== 'error') showEdit();
  }
  window.addEventListener('hashchange', openFromHash);
  // Holdings, loans and goals all feed the plan figures, so refresh on change.
  document.addEventListener('vm:holdings-changed', load);
  // Any dependent tool's empty state can open the one snapshot editor instead
  // of leaving the user at a dead end.
  document.addEventListener('click', (event) => {
    const trigger = event.target && event.target.closest
      ? event.target.closest('[data-open-plan-setup]')
      : null;
    if (!trigger) return;
    event.preventDefault();
    showEdit();
  });
  window.VMPlanSetup = Object.freeze({ open: showEdit, hasSnapshot: () => !!state.snapshot });
  window.VMPlanRender = render;

  await load();
  openFromHash();
})();
