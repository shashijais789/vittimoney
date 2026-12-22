// dashboard-records.js — Goals and loans for the encrypted dashboard.
// UI code talks only to DataProvider, so records stay encrypted at rest and a
// future cloud provider can be swapped in without changing this file. The pure
// math helpers are exposed for the regression tests.

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function number(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function money(value) {
    if (window.VittiCurrency) return window.VittiCurrency.formatINR(value);
    const n = Math.abs(number(value));
    const [whole, decimals] = n.toFixed(2).split('.');
    const last3 = whole.slice(-3);
    const rest = whole.slice(0, -3);
    const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
    return (number(value) < 0 ? '−' : '') + symbol() + grouped + '.' + decimals;
  }

  let currencySymbol = '₹';
  // Record amounts are stored in INR; the suffix on those fields stays ₹ even
  // when the display currency for calculators changes.
  function symbol() {
    return '₹';
  }

  function todayString() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // One shared date boundary: a missing helper fails closed, never throws.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  function daysInMonth(year, month) {
    return new Date(year, month + 1, 0).getDate();
  }

  function addMonths(date, months) {
    const result = new Date(date.getTime());
    const day = result.getDate();
    result.setDate(1);
    result.setMonth(result.getMonth() + Math.max(0, Math.floor(months)));
    result.setDate(Math.min(day, daysInMonth(result.getFullYear(), result.getMonth())));
    return result;
  }

  function monthsUntil(dateValue, now) {
    if (!dateValue) return 0;
    const iso = calendarDay(dateValue);
    if (!iso) return 0;
    const target = new Date(iso + 'T00:00:00');
    if (Number.isNaN(target.getTime())) return 0;
    const base = now || new Date();
    let months = (target.getFullYear() - base.getFullYear()) * 12 + target.getMonth() - base.getMonth();
    if (target.getDate() < base.getDate()) months -= 1;
    return Math.max(0, months);
  }

  function formatMonth(value) {
    if (!value) return 'No date';
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return String(value);
      return value.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
    }
    const iso = calendarDay(value);
    if (!iso) return String(value);
    const date = new Date(iso + 'T00:00:00');
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  }

  function goalMetrics(goal, now) {
    const source = goal || {};
    const target = Math.max(0, number(source.targetAmount));
    const saved = Math.max(0, number(source.saved));
    const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    const months = monthsUntil(source.targetDate, now);
    const remaining = Math.max(0, target - saved);
    const needed = months > 0 ? remaining / months : (remaining > 0 ? null : 0);
    const planned = Math.max(0, number(source.monthlyContribution));
    return { target, saved, pct, months, remaining, needed, planned };
  }

  function loanMetrics(loan) {
    const source = loan || {};
    const principal = Math.max(0, number(source.principal));
    const rate = Math.max(0, number(source.annualRate));
    const months = Math.max(0, Math.floor(number(source.monthsRemaining)));
    const manual = Math.max(0, number(source.monthlyEmi));
    let calculated = 0;
    if (principal > 0 && months > 0) {
      calculated = window.VMFinance && typeof window.VMFinance.emi === 'function'
        ? Math.max(0, number(window.VMFinance.emi({ principal, annualRate: rate, months }).monthlyEmi))
        : principal / months;
    }
    const emi = manual > 0 ? manual : calculated;
    const interest = Math.max(0, emi * months - principal);
    return { principal, rate, months, emi, interest, payoff: addMonths(new Date(), months) };
  }

  window.VMRecordsMath = { monthsUntil, goalMetrics, loanMetrics };

  (async function init() {
    const ready = window.AppReady ? await window.AppReady : false;
    if (ready !== true || !$('goalList') || !$('loanList')) return;

    const GOAL_LABEL = 'Goal';
    const LOAN_TYPES = {
      home: 'Home', car: 'Car', education: 'Education', personal: 'Personal',
      credit: 'Credit card', other: 'Other'
    };
    const TYPED_LOAN_TITLES = {
      home: 'Add home loan', car: 'Add car loan', education: 'Add education loan',
      personal: 'Add personal loan', credit: 'Add credit card loan', other: 'Add other loan'
    };

    let goals = [];
    let loans = [];
    let editingGoalId = null;
    let editingLoanId = null;
    let typedLoanKey = null;

    function updateSuffixes() {
      document.querySelectorAll('#goalForm [data-suffix], #loanForm [data-suffix]').forEach((el) => {
        el.dataset.suffix = symbol();
      });
    }

    function setGoalFormVisible(show) {
      $('addGoalBtn').setAttribute('aria-expanded', String(show));
      if (show) {
        window.VMModal.open({
          title: $('goalFormTitle').textContent,
          element: $('goalForm'),
          focus: '#goalName',
          onClose: hideGoalForm
        });
      } else if (window.VMModal.isOpen()) {
        window.VMModal.close(true);
      }
    }

    function setLoanFormVisible(show, returnFocus) {
      if (show) {
        window.VMModal.open({
          title: $('loanFormTitle').textContent,
          element: $('loanForm'),
          focus: '#loanName',
          returnFocus: returnFocus,
          onClose: hideLoanForm
        });
      } else if (window.VMModal.isOpen()) {
        window.VMModal.close(true);
      }
    }

    async function load() {
      goals = await DataProvider.listGoals();
      loans = await DataProvider.listLoans();
      goals.sort((a, b) => String(a.targetDate || '9999').localeCompare(String(b.targetDate || '9999')));
      loans.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      render();
      document.dispatchEvent(new Event('vm:records-changed'));
    }

    function renderGoals() {
      const fireGoal = goals.find((g) => g.kind === 'fire');
      const targets = goals.filter((g) => g.kind !== 'fire');
      const list = $('goalList');
      let html = '';

      if (fireGoal) {
        html += `<div class="goal-row">
          <div class="goal-main">
            <div class="goal-title"><strong>Retirement</strong><span class="goal-badge plan">FIRE plan</span></div>
            <div class="goal-sub">Target age ${escapeHtml(fireGoal.targetAge || 60)} · managed in your money snapshot</div>
          </div>
          <div class="goal-value"><strong>Plan</strong><small>Linked to calculators</small></div>
          <div class="row-actions"><a class="row-action sm" href="#planSetup">Edit snapshot</a></div>
        </div>`;
      }

      if (targets.length === 0 && !fireGoal) {
        html = '<p class="empty-state">No goals yet. <button type="button" class="empty-state-action" data-add-goal>Add a savings target</button> to track your progress.</p>';
      } else {
        html += targets.map((goal) => {
          const metrics = goalMetrics(goal);
          const name = escapeHtml(goal.name || 'Goal');
          const needText = metrics.needed == null
            ? (metrics.remaining > 0 ? 'Target date passed' : 'Fully funded')
            : (metrics.needed > 0 ? money(metrics.needed) + '/mo needed (no growth)' : 'Fully funded');
          const plannedText = metrics.planned > 0 ? ' · planned ' + money(metrics.planned) + '/mo' : '';
          return `<div class="goal-row">
            <div class="goal-main">
              <div class="goal-title"><strong>${name}</strong><span class="goal-badge">${GOAL_LABEL}</span></div>
              <div class="goal-sub">Target ${formatMonth(goal.targetDate)} · ${escapeHtml(needText)}${escapeHtml(plannedText)}</div>
              <div class="goal-progress" role="progressbar" aria-label="Progress for ${name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${metrics.pct}">
                <i style="width:${metrics.pct}%"></i>
              </div>
            </div>
            <div class="goal-value"><strong>${money(metrics.saved)}</strong><small>of ${money(metrics.target)} · ${metrics.pct}%</small></div>
            <div class="row-actions">
              <button class="row-action sm" data-edit-goal="${escapeHtml(goal.id)}" aria-label="Edit goal: ${name}">Edit</button>
              <button class="danger sm" data-del-goal="${escapeHtml(goal.id)}" aria-label="Delete goal: ${name}">&times;</button>
            </div>
          </div>`;
        }).join('');
      }

      list.innerHTML = html;
      list.querySelectorAll('[data-edit-goal]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const goal = goals.find((g) => g.id === btn.dataset.editGoal && g.kind !== 'fire');
          if (goal) showGoalForm(goal);
        });
      });
      list.querySelectorAll('[data-del-goal]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const goal = goals.find((g) => g.id === btn.dataset.delGoal && g.kind !== 'fire');
          if (!goal) return;
          const ok = window.VMModal
            ? await window.VMModal.confirm({ title: 'Delete goal', message: 'Delete this goal?', confirmLabel: 'Delete', danger: true })
            : window.confirm('Delete this goal?');
          if (!ok) return;
          await DataProvider.deleteGoal(goal.id);
          await load();
        });
      });
    }

    function renderLoans() {
      const items = loans.map((loan) => ({ loan, metrics: loanMetrics(loan) }));
      const totals = items.reduce((acc, item) => ({
        principal: acc.principal + item.metrics.principal,
        emi: acc.emi + item.metrics.emi,
        interest: acc.interest + item.metrics.interest
      }), { principal: 0, emi: 0, interest: 0 });

      $('loanTotalOutstanding').textContent = money(totals.principal);
      $('loanTotalEmi').textContent = money(totals.emi);
      $('loanTotalInterest').textContent = money(totals.interest);

      const list = $('loanList');
      if (items.length === 0) {
        list.innerHTML = '<p class="empty-state">No loans yet. Add one to see EMI and payoff estimates.</p>';
        return;
      }

      list.innerHTML = items.map(({ loan, metrics }) => {
        const name = escapeHtml(loan.name || 'Loan');
        const type = escapeHtml(LOAN_TYPES[loan.loanType] || loan.loanType || 'Other');
        const payoffText = metrics.months > 0 ? 'ends ' + formatMonth(metrics.payoff) : 'Paid off';
        const sub = metrics.months > 0
          ? 'EMI ' + money(metrics.emi) + ' · ' + metrics.months + ' mo left · ' + payoffText
          : 'No months remaining';
        return `<div class="loan-row">
          <div class="loan-main">
            <div class="loan-title"><strong>${name}</strong><span class="goal-badge">${type}</span></div>
            <div class="loan-sub">${escapeHtml(sub)}</div>
          </div>
          <div class="loan-value"><strong>${money(metrics.principal)}</strong><small>interest ≈ ${money(metrics.interest)}</small></div>
          <div class="row-actions">
            <button class="row-action sm" data-edit-loan="${escapeHtml(loan.id)}" aria-label="Edit loan: ${name}">Edit</button>
            <button class="danger sm" data-del-loan="${escapeHtml(loan.id)}" aria-label="Delete loan: ${name}">&times;</button>
          </div>
        </div>`;
      }).join('');

      list.querySelectorAll('[data-edit-loan]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const loan = loans.find((l) => l.id === btn.dataset.editLoan);
          if (loan) showLoanForm(loan, undefined, btn);
        });
      });
      list.querySelectorAll('[data-del-loan]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const loan = loans.find((l) => l.id === btn.dataset.delLoan);
          if (!loan) return;
          const ok = window.VMModal
            ? await window.VMModal.confirm({ title: 'Delete loan', message: 'Delete this loan?', confirmLabel: 'Delete', danger: true })
            : window.confirm('Delete this loan?');
          if (!ok) return;
          await DataProvider.deleteLoan(loan.id);
          await load();
        });
      });
    }

    function render() {
      updateSuffixes();
      renderGoals();
      renderLoans();
    }

    function showGoalForm(goal) {
      editingGoalId = goal ? goal.id : null;
      $('goalFormTitle').textContent = goal ? 'Edit goal' : 'New goal';
      $('saveGoalBtn').textContent = goal ? 'Save changes' : 'Save';
      $('goalName').value = goal ? (goal.name || '') : '';
      $('goalTarget').value = goal ? (goal.targetAmount || '') : '';
      $('goalSaved').value = goal ? (goal.saved || 0) : '';
      $('goalDate').value = goal ? (goal.targetDate || '') : '';
      $('goalMonthly').value = goal ? (goal.monthlyContribution || '') : '';
      $('goalError').textContent = '';
      setGoalFormVisible(true);
    }

    function hideGoalForm() {
      editingGoalId = null;
      $('goalFormTitle').textContent = 'New goal';
      $('saveGoalBtn').textContent = 'Save';
      $('goalName').value = '';
      $('goalTarget').value = '';
      $('goalSaved').value = '';
      $('goalDate').value = '';
      $('goalMonthly').value = '';
      $('goalError').textContent = '';
      setGoalFormVisible(false);
    }

    // A Planner run can hand a goal over through sessionStorage. This only
    // opens the ordinary form with editable values; the profile is unchanged
    // until the user presses Save.
    function applyGoalPrefill() {
      let raw = null;
      try { raw = sessionStorage.getItem('vm_goal_prefill'); } catch (e) { return false; }
      if (!raw) return false;
      try { sessionStorage.removeItem('vm_goal_prefill'); } catch (e) { /* storage blocked */ }
      let prefill = null;
      try { prefill = JSON.parse(raw); } catch (e) { return false; }
      if (!prefill || typeof prefill !== 'object' || Array.isArray(prefill)) return false;
      showGoalForm(null);
      $('goalFormTitle').textContent = 'New goal · prefilled from your run';
      if (prefill.name) $('goalName').value = prefill.name;
      if (prefill.targetAmount != null) $('goalTarget').value = prefill.targetAmount;
      if (prefill.saved != null) $('goalSaved').value = prefill.saved;
      if (prefill.targetDate) $('goalDate').value = prefill.targetDate;
      if (prefill.monthlyContribution != null) $('goalMonthly').value = prefill.monthlyContribution;
      $('goalError').textContent = '';
      return true;
    }

    function showLoanForm(loan, typeKey, trigger) {
      editingLoanId = loan ? loan.id : null;
      typedLoanKey = !loan && Object.prototype.hasOwnProperty.call(TYPED_LOAN_TITLES, typeKey) ? typeKey : null;
      $('loanFormTitle').textContent = loan
        ? 'Edit loan'
        : (typedLoanKey ? TYPED_LOAN_TITLES[typedLoanKey] : 'New loan');
      $('saveLoanBtn').textContent = loan ? 'Save changes' : 'Save';
      $('loanName').value = loan ? (loan.name || '') : '';
      if (loan) ensureOption($('loanType'), loan.loanType, LOAN_TYPES[loan.loanType] || loan.loanType);
      $('loanType').value = typedLoanKey ? typedLoanKey : (loan ? (loan.loanType || 'home') : 'home');
      $('loanPrincipal').value = loan ? (loan.principal || '') : '';
      $('loanRate').value = loan ? (loan.annualRate || 0) : '';
      $('loanMonths').value = loan ? (loan.monthsRemaining || '') : '';
      $('loanEmi').value = loan && loan.monthlyEmi ? loan.monthlyEmi : '';
      $('loanStart').value = loan ? (loan.startDate || '') : '';
      $('loanError').textContent = '';

      let returnFocus = null;
      if (typedLoanKey) {
        const key = typedLoanKey;
        returnFocus = function () {
          const add = Array.from(document.querySelectorAll('[data-add-loan]'))
            .find((el) => el.dataset.addLoan === key);
          return add || $('addLoanBtn');
        };
      } else if (loan && editingLoanId) {
        const id = editingLoanId;
        returnFocus = function () {
          const edit = Array.from(document.querySelectorAll('[data-edit-loan]'))
            .find((el) => el.dataset.editLoan === id);
          return edit || $('addLoanBtn');
        };
      } else {
        returnFocus = (trigger && trigger.nodeType === 1) ? trigger : $('addLoanBtn');
      }
      setLoanFormVisible(true, returnFocus);
    }

    function hideLoanForm() {
      editingLoanId = null;
      typedLoanKey = null;
      $('loanFormTitle').textContent = 'New loan';
      $('saveLoanBtn').textContent = 'Save';
      $('loanName').value = '';
      $('loanType').value = 'home';
      $('loanPrincipal').value = '';
      $('loanRate').value = '';
      $('loanMonths').value = '';
      $('loanEmi').value = '';
      $('loanStart').value = '';
      $('loanError').textContent = '';
      setLoanFormVisible(false);
    }

    function ensureOption(select, value, label) {
      if (!value) return;
      const exists = Array.from(select.options).some((option) => option.value === value);
      if (!exists) select.add(new Option(label || value, value));
    }

    $('addGoalBtn').addEventListener('click', () => showGoalForm(null));
    $('addGoalPencil').addEventListener('click', () => showGoalForm(null));
    const addGoalEmptyLink = $('addGoalEmptyLink');
    if (addGoalEmptyLink) addGoalEmptyLink.addEventListener('click', (e) => { e.preventDefault(); showGoalForm(null); });
    document.addEventListener('click', (event) => {
      const add = event.target.closest && event.target.closest('[data-add-goal]');
      if (add) showGoalForm(null);
    });
    $('cancelGoalBtn').addEventListener('click', hideGoalForm);
    $('goalForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = $('goalName').value.trim();
      const target = Number($('goalTarget').value);
      const saved = $('goalSaved').value === '' ? 0 : Number($('goalSaved').value);
      const date = $('goalDate').value;
      const monthly = $('goalMonthly').value === '' ? 0 : Number($('goalMonthly').value);
      const err = $('goalError');
      err.textContent = '';
      if (!name) { err.textContent = 'Please enter a goal name.'; $('goalName').focus(); return; }
      if (!Number.isFinite(target) || target <= 0) { err.textContent = 'Enter a target amount greater than zero.'; $('goalTarget').focus(); return; }
      if (!Number.isFinite(saved) || saved < 0) { err.textContent = 'Saved amount cannot be negative.'; $('goalSaved').focus(); return; }
      if (!date) { err.textContent = 'Please choose a target date.'; $('goalDate').focus(); return; }
      if (!Number.isFinite(monthly) || monthly < 0) { err.textContent = 'Monthly contribution cannot be negative.'; $('goalMonthly').focus(); return; }
      const existing = editingGoalId ? goals.find((g) => g.id === editingGoalId && g.kind !== 'fire') : null;
      if (editingGoalId && !existing) { err.textContent = 'This goal is no longer available.'; return; }
      const record = Object.assign({}, existing || {}, {
        kind: existing && existing.kind ? existing.kind : 'target',
        name, targetAmount: target, saved, targetDate: date, monthlyContribution: monthly
      });
      const btn = $('saveGoalBtn');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        await DataProvider.saveGoal(record);
        hideGoalForm();
        await load();
      } catch (e) {
        err.textContent = e.message || 'Could not save goal.';
      } finally {
        btn.disabled = false;
        btn.textContent = editingGoalId ? 'Save changes' : 'Save';
      }
    });

    document.addEventListener('click', (event) => {
      const add = event.target.closest && event.target.closest('[data-add-loan]');
      if (!add) return;
      const key = add.dataset.addLoan;
      if (Object.prototype.hasOwnProperty.call(TYPED_LOAN_TITLES, key)) showLoanForm(null, key, add);
    });
    $('addLoanBtn').addEventListener('click', function () { showLoanForm(null, undefined, $('addLoanBtn')); });
    $('addLoanPencil').addEventListener('click', function () { showLoanForm(null, undefined, $('addLoanPencil')); });
    $('cancelLoanBtn').addEventListener('click', hideLoanForm);
    $('loanType').addEventListener('change', function () {
      if (!typedLoanKey) return;
      const title = TYPED_LOAN_TITLES[$('loanType').value];
      if (!title) return;
      $('loanFormTitle').textContent = title;
      const modalTitle = $('vmModalTitle');
      if (modalTitle) modalTitle.textContent = title;
    });
    $('loanForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = $('loanName').value.trim();
      const type = $('loanType').value;
      const principal = Number($('loanPrincipal').value);
      const rate = $('loanRate').value === '' ? 0 : Number($('loanRate').value);
      const months = Number($('loanMonths').value);
      const emiRaw = $('loanEmi').value;
      const emi = emiRaw === '' ? 0 : Number(emiRaw);
      const startDate = $('loanStart').value;
      const err = $('loanError');
      err.textContent = '';
      if (!name) { err.textContent = 'Please enter a loan name.'; $('loanName').focus(); return; }
      if (!Number.isFinite(principal) || principal <= 0) { err.textContent = 'Enter an outstanding amount greater than zero.'; $('loanPrincipal').focus(); return; }
      if (!Number.isFinite(rate) || rate < 0) { err.textContent = 'Interest rate cannot be negative.'; $('loanRate').focus(); return; }
      if (!Number.isFinite(months) || months <= 0) { err.textContent = 'Enter the number of months remaining.'; $('loanMonths').focus(); return; }
      if (!Number.isFinite(emi) || emi < 0) { err.textContent = 'Monthly EMI cannot be negative.'; $('loanEmi').focus(); return; }
      const existing = editingLoanId ? loans.find((l) => l.id === editingLoanId) : null;
      if (editingLoanId && !existing) { err.textContent = 'This loan is no longer available.'; return; }
      const record = Object.assign({}, existing || {}, {
        kind: existing && existing.kind ? existing.kind : 'loan',
        name, loanType: type, principal, annualRate: rate,
        monthsRemaining: Math.floor(months), monthlyEmi: emi, startDate
      });
      const btn = $('saveLoanBtn');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        const scrollYBeforeSave = window.scrollY;
        await DataProvider.saveLoan(record);
        await load();
        hideLoanForm();
        window.requestAnimationFrame(() => window.scrollTo(0, scrollYBeforeSave));
      } catch (e) {
        err.textContent = e.message || 'Could not save loan.';
      } finally {
        btn.disabled = false;
        btn.textContent = editingLoanId ? 'Save changes' : 'Save';
      }
    });

    if (window.VittiCurrency) {
      window.VittiCurrency.onChange(() => { currencySymbol = window.VittiCurrency.symbol; render(); });
    }

    document.addEventListener('vm:external-change', () => { load().catch(() => {}); });

    await load();
    applyGoalPrefill();
  })();
})();
