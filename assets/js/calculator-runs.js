// calculator-runs.js — opt-in bridge between public calculators and the
// encrypted dashboard. Anonymous visitors are unaffected. Calculations are
// saved to the profile only when one is unlocked; changing the dashboard plan
// additionally requires the explicit "Apply to my plan" button.

(function () {
  'use strict';

  const ready = (async function () {
    if (window.AppReady) return await window.AppReady;
    return false;
  })();

  // Account calculator pages register a DOM prefill handler. The run itself is
  // always decrypted through DataProvider before the handler sees it.
  let prefillHandler = null;

  function monthKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function signedIn(state) {
    return state === true && window.Auth && typeof window.Auth.isLoggedIn === 'function' &&
      window.Auth.isLoggedIn();
  }

  async function canSave() {
    return signedIn(await ready);
  }

  function setStatus(el, message) {
    if (!el) return;
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    if (!message) {
      el.textContent = '';
      el.classList.remove('show');
      return;
    }
    // #planStatus is display:none until .show is applied. Mount it first and
    // force that style change to commit, then write the text so assistive tech
    // sees the update in an already-visible polite live region. #saveMsg is
    // only a transient visual chip and is not announced as a second status.
    el.hidden = false;
    el.style.display = '';
    el.classList.add('show');
    void el.offsetWidth;
    el.textContent = message;
  }

  async function saveRun(payload) {
    if (!(await canSave())) return null;
    const run = await window.DataProvider.saveRun({
      tool: payload.tool,
      inputs: payload.inputs || {},
      outputs: payload.outputs || {},
      ruleset: payload.ruleset || null,
      source: 'calculator'
    });
    if (payload.analytics && window.Analytics) {
      // Local, consented analytics only; capture never makes a network call.
      await window.Analytics.capture('calculator_run', payload.analytics);
    }
    return run;
  }

  function registerPrefill(handler) {
    prefillHandler = typeof handler === 'function' ? handler : null;
  }

  async function loadRun(id) {
    if (!(await canSave())) throw new Error('Unlock a profile before opening a saved run.');
    if (!id) throw new Error('This saved run is no longer available.');
    const run = await window.DataProvider.getRun(id);
    if (!run || !run.tool) throw new Error('This saved run is no longer available.');
    if (prefillHandler) await prefillHandler(run);
    return run;
  }

  async function latestSnapshot() {
    const snapshots = await window.DataProvider.listBaselineSnapshots();
    return snapshots[0] || null;
  }

  // Planner-only prefill: the embedded calculator starts from the saved money
  // snapshot where the schemas match (income, expenses, age). The fields stay
  // ordinary editable inputs and the status line says where the values came
  // from. Nothing is written back, and a user who already stored inputs keeps
  // them.
  const SNAPSHOT_PREFILL = Object.freeze({
    'income-tax': function (snapshot) {
      const inputs = (snapshot && snapshot.inputs) || {};
      // `income` is canonical monthly, and the tax calculator wants annual
      // gross; `grossIncome` is the raw typed figure and may be monthly.
      const annual = (Number(inputs.income) || 0) * 12 || Number(inputs.grossIncome) || 0;
      return annual > 0 ? { gross: Math.round(annual) } : {};
    },
    'fire-number': function (snapshot) {
      const inputs = (snapshot && snapshot.inputs) || {};
      const values = {};
      if (Number(inputs.expenses) > 0) values.expenses = Math.round(Number(inputs.expenses));
      const age = ageFromDob(inputs.dob) || (Number(inputs.age) > 0 ? Math.round(Number(inputs.age)) : 0);
      if (age > 0) values.curAge = age;
      return values;
    }
  });

  function ageFromDob(dob) {
    if (!dob) return 0;
    const born = new Date(dob);
    if (isNaN(born.getTime())) return 0;
    const now = new Date();
    let age = now.getFullYear() - born.getFullYear();
    const beforeBirthday = now.getMonth() < born.getMonth() ||
      (now.getMonth() === born.getMonth() && now.getDate() < born.getDate());
    if (beforeBirthday) age -= 1;
    return age > 0 && age < 120 ? age : 0;
  }

  async function prefillFromSnapshot() {
    const tool = calculatorTool();
    const build = SNAPSHOT_PREFILL[tool];
    if (!build) return false;
    let wanted = false;
    try { wanted = new URLSearchParams(window.location.search).get('prefill') === '1'; } catch (e) { wanted = false; }
    if (!wanted) return false;
    // Never overwrite inputs the user already chose on this device.
    if (storedInputs()) return false;
    if (!(await canSave())) return false;
    const snapshot = await latestSnapshot();
    if (!snapshot) return false;
    const values = build(snapshot) || {};
    let touched = 0;
    Object.keys(values).forEach(function (id) {
      const field = document.getElementById(id);
      if (!field) return;
      field.value = values[id];
      field.dataset.vmPrefill = '1';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
      touched += 1;
    });
    if (!touched) return false;
    setStatus(
      document.getElementById('planStatus'),
      'Prefilled from your money snapshot. Edit anything before saving.'
    );
    return true;
  }

  async function replaceSnapshot(snapshot) {
    const oldId = snapshot.id;
    const replacement = Object.assign({}, snapshot);
    delete replacement.id;
    delete replacement.createdAt;
    delete replacement.profileId;
    // Write first: deleting the old snapshot up front would leave the plan
    // empty if the replacement write failed.
    const saved = await window.DataProvider.saveSnapshot(replacement);
    if (oldId && oldId !== saved.id) {
      try {
        await window.DataProvider.deleteSnapshot(oldId);
      } catch (e) {
        // The replacement is durable; a stale copy is better than no plan.
        console.warn('Could not remove the previous snapshot:', e.message);
      }
    }
    return saved;
  }

  async function applyToPlan(payload) {
    if (!(await canSave())) throw new Error('Unlock a profile before applying results.');
    const tool = payload.tool;
    const inputs = payload.inputs || {};

    if (tool === 'fire-number') {
      const snapshot = await latestSnapshot() || {
        month: monthKey(),
        ruleset: window.VMFinance ? window.VMFinance.activeRuleset : null,
        inputs: {}
      };
      const goals = await window.DataProvider.listGoals();
      const linked = snapshot.fireGoalId
        ? goals.find((g) => g.id === snapshot.fireGoalId && g.kind === 'fire')
        : null;
      const goal = linked || goals.find((g) => g.kind === 'fire') || { kind: 'fire', name: 'FIRE goal' };
      Object.assign(goal, {
        targetAge: inputs.targetAge,
        inflation: inputs.inflation,
        expectedReturn: inputs.expectedReturn,
        swr: inputs.swr,
        lifestyle: inputs.lifestyle,
        partTimeIncome: inputs.partTimeIncome || 0
      });
      await window.DataProvider.saveGoal(goal);

      const base = snapshot.inputs || {};
      snapshot.month = monthKey();
      snapshot.ruleset = window.VMFinance ? window.VMFinance.activeRuleset : snapshot.ruleset;
      snapshot.fireGoalId = goal.id;
      const nextInputs = Object.assign({}, base, {
        age: inputs.currentAge,
        expenses: inputs.expenses,
        corpus: inputs.corpus,
        targetAge: inputs.targetAge,
        riskProfile: base.riskProfile || 'regular'
      });
      // Keep the precise DOB from onboarding; only approximate it when an
      // older profile never collected one.
      if (!nextInputs.dob && window.VMPlan && inputs.currentAge) {
        nextInputs.dob = window.VMPlan.yearsAgoDate(inputs.currentAge);
      }
      snapshot.inputs = nextInputs;
      await replaceSnapshot(snapshot);

      if (inputs.monthlyInvestment > 0) {
        await window.DataProvider.saveSip({
          type: 'planned',
          source: 'fire-number',
          amount: inputs.monthlyInvestment,
          purpose: 'fire'
        });
      }
      return { goal, snapshot };
    }

    if (tool === 'income-tax') {
      const snapshot = await latestSnapshot() || {
        month: monthKey(),
        ruleset: window.VMFinance ? window.VMFinance.activeRuleset : null,
        inputs: { deductions: {} }
      };
      const base = snapshot.inputs || {};
      snapshot.month = monthKey();
      snapshot.ruleset = payload.ruleset || snapshot.ruleset;
      const annualIncome = inputs.annualIncome != null
        ? Number(inputs.annualIncome) || 0
        : (Number(inputs.monthlyIncome) || 0) * 12;
      snapshot.inputs = Object.assign({}, base, {
        // Canonical contract: saved snapshots always store monthly income.
        // The annual figure and its period stay for the dashboard edit form.
        income: inputs.monthlyIncome != null
          ? Number(inputs.monthlyIncome) || 0
          : annualIncome / 12,
        grossIncome: annualIncome,
        incomePeriod: 'annual',
        salaried: inputs.salaried !== false,
        taxRegime: payload.outputs && payload.outputs.recommended,
        deductions: Object.assign({}, base.deductions || {}, inputs.deductions || {})
      });
      return replaceSnapshot(snapshot);
    }

    if (tool === 'sip-goal') {
      const sip = await window.DataProvider.saveSip({
        type: 'planned',
        source: 'sip-goal',
        amount: inputs.monthlySip,
        target: inputs.target,
        months: inputs.months,
        annualRate: inputs.annualRate,
        inflation: inputs.inflation || 0,
        direction: inputs.direction
      });
      if (inputs.target > 0) {
        const goals = await window.DataProvider.listGoals();
        let goal = goals.find((g) => g.kind === 'savings' && g.name === 'SIP goal') ||
          { kind: 'savings', name: 'SIP goal' };
        Object.assign(goal, {
          targetAmount: inputs.target,
          monthlySip: inputs.monthlySip,
          months: inputs.months,
          annualRate: inputs.annualRate
        });
        await window.DataProvider.saveGoal(goal);
      }
      const snapshot = await latestSnapshot() || {
        month: monthKey(),
        ruleset: window.VMFinance ? window.VMFinance.activeRuleset : null,
        inputs: {}
      };
      const base = snapshot.inputs || {};
      snapshot.month = monthKey();
      snapshot.inputs = Object.assign({}, base, {
        desiredMonthlySavings: inputs.monthlySip > 0 ? inputs.monthlySip : base.desiredMonthlySavings
      });
      await replaceSnapshot(snapshot);
      return sip;
    }

    throw new Error('Unknown calculator: ' + tool);
  }

  // Each public calculator persists its inputs under its own localStorage key.
  // Reset and the restore notice are shared here so all six pages behave the
  // same way without duplicating reset logic in every calculator.
  const TOOL_STORAGE = Object.freeze({
    'home-loan': 'loanCalc',
    'fire-number': 'fireCalc',
    'income-tax': 'incomeTaxCalc',
    'other-loan': 'otherLoanCalc',
    'ppf': 'ppfCalc',
    'sip-goal': 'sipCalc'
  });
  const RESET_FLAG = 'vm_calc_reset';

  function calculatorTool() {
    // The Planner embeds the signed-in copies under /dashboard/tools/<tool>/,
    // whose path has no "calculators" segment, so read the same marker those
    // pages already expose to account-tools.js.
    const marked = document.documentElement.dataset.accountTool ||
      (document.body && document.body.dataset.accountTool);
    if (marked) return marked;
    const parts = (window.location.pathname || '').split('/').filter(Boolean);
    const index = parts.indexOf('calculators');
    return index !== -1 ? parts[index + 1] || '' : '';
  }

  function storageKey() {
    return TOOL_STORAGE[calculatorTool()] || '';
  }

  function storedInputs() {
    const key = storageKey();
    if (!key) return false;
    try { return !!localStorage.getItem(key); } catch (e) { return false; }
  }

  function revealReset() {
    const button = document.getElementById('resetBtn');
    if (button) button.hidden = !storedInputs();
  }

  function announceReset() {
    const tool = calculatorTool();
    let flagged = false;
    try { flagged = sessionStorage.getItem(RESET_FLAG) === tool; } catch (e) { /* storage blocked */ }
    if (!flagged) return false;
    try { sessionStorage.removeItem(RESET_FLAG); } catch (e) { /* storage blocked */ }
    setStatus(document.getElementById('planStatus'), 'Started fresh with the default inputs.');
    return true;
  }

  function attachReset() {
    const button = document.getElementById('resetBtn');
    if (!button || !storageKey()) return;
    revealReset();
    button.addEventListener('click', function () {
      try { localStorage.removeItem(storageKey()); } catch (e) { /* storage blocked */ }
      try { sessionStorage.setItem(RESET_FLAG, calculatorTool()); } catch (e) { /* storage blocked */ }
      button.disabled = true;
      window.location.reload();
    });
  }

  function initSaveSemantics() {
    attachReset();
    if (announceReset()) return;
    const announce = function () {
      if (!storedInputs()) return;
      const status = document.getElementById('planStatus');
      if (!status || status.textContent.trim()) return;
      setStatus(status, 'Restored your last inputs from this device. Use Reset to start over.');
    };
    // The calculator's own loadFromStorage() runs after this script, so read
    // the restored state once the page has finished loading.
    if (document.readyState === 'complete') announce();
    else window.addEventListener('load', announce, { once: true });
  }

  async function attachSave(options) {
    const button = document.getElementById(options.buttonId || 'saveBtn');
    if (!button) return;
    const fallbackLabel = button.textContent;
    const label = function () {
      return button.dataset.vmSaveMode === 'run' ? 'Save run'
        : button.dataset.vmSaveMode === 'inputs' ? 'Save inputs' : fallbackLabel;
    };
    // Signed-in Save stores an encrypted run in the dashboard; anonymous Save
    // only keeps inputs on this device. Say which one the button does.
    ready.then(function (state) {
      button.dataset.vmSaveMode = signedIn(state) ? 'run' : 'inputs';
      if (!button.disabled) button.textContent = label();
    });
    button.addEventListener('click', async function () {
      button.disabled = true;
      button.textContent = 'Saving…';
      try {
        if (options.calculate) await options.calculate();
        const run = options.getRun ? options.getRun() : null;
        if (!run) {
          setStatus(document.getElementById(options.statusId), 'Check the inputs before saving.');
          return;
        }

        if (options.saveLocal) options.saveLocal();
        revealReset();

        const state = await ready;
        if (!signedIn(state)) {
          setStatus(
            document.getElementById(options.statusId),
            options.localMessage || 'Saved inputs on this device only.'
          );
          if (options.showSaved) options.showSaved();
          return;
        }
        const saved = await saveRun(run);
        if (saved) {
          window.dispatchEvent(new CustomEvent('vm:runs-changed'));
          // DOM events do not cross frames. The Planner embeds calculators in
          // a same-origin iframe, so tell its saved-runs list to refresh there
          // and offer the matching record hand-off.
          if (window.parent !== window && document.documentElement.dataset.embed === '1') {
            window.parent.postMessage({ type: 'vm:runs-changed', source: 'vittimoney-calculator' }, '*');
            window.parent.postMessage({
              type: 'vm:run-saved',
              source: 'vittimoney-calculator',
              tool: saved.tool || run.tool,
              runId: saved.id
            }, '*');
          }
        }
        setStatus(
          document.getElementById(options.statusId),
          saved ? (options.savedMessage || 'Saved to your dashboard.') : 'Saved inputs on this device.'
        );
        if (options.showSaved) options.showSaved();
      } catch (e) {
        setStatus(document.getElementById(options.statusId), e.message || 'Could not save this calculation.');
      } finally {
        button.disabled = false;
        button.textContent = label();
      }
    });
  }

  async function attachApply(options) {
    const button = document.getElementById(options.buttonId);
    if (!button) return;
    // Signed out, the button still redirects to login with reason=apply, but it
    // first says why in the status region and names the destination, so the
    // jump is never silent.
    ready.then(function (state) {
      if (signedIn(state)) return;
      button.setAttribute('aria-description',
        'Needs an unlocked profile. You will be asked to sign in first.');
      button.title = 'Sign in to apply these results to your plan.';
    });
    button.addEventListener('click', async function () {
      const state = await ready;
      if (!signedIn(state)) {
        const target = window.location.pathname + window.location.search + window.location.hash;
        setStatus(
          document.getElementById(options.statusId),
          'Applying results needs your unlocked profile. Taking you to sign in — nothing is saved yet.'
        );
        window.location.href = typeof window.VMLoginUrl === 'function'
          ? window.VMLoginUrl(target, 'apply')
          : (window.VM_BASE || './') + 'login/index.html?redirect=' + encodeURIComponent(target);
        return;
      }
      const run = options.getRun ? options.getRun() : null;
      if (!run) {
        setStatus(document.getElementById(options.statusId), 'Run Calculate first.');
        return;
      }
      const ok = window.VMModal
        ? await window.VMModal.confirm({ title: 'Apply to plan', message: 'Apply these results to your dashboard plan? Existing plan inputs will be updated.', confirmLabel: 'Apply', danger: false })
        : window.confirm('Apply these results to your dashboard plan? Existing plan inputs will be updated.');
      if (!ok) return;

      const originalText = button.textContent;
      button.disabled = true;
      button.textContent = 'Applying…';
      try {
        await applyToPlan(run);
        setStatus(document.getElementById(options.statusId), 'Applied to your dashboard plan.');
      } catch (e) {
        setStatus(document.getElementById(options.statusId), e.message || 'Could not apply these results.');
      } finally {
        button.disabled = false;
        button.textContent = originalText;
      }
    });
  }

  function enhanceCalculatorUx() {
    const calcBtn = document.getElementById('calculate');
    const results = document.getElementById('results');
    if (!calcBtn || !results) return;

    // Enter in a field calculates (calculators use buttons, not forms).
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing) return;
      const t = e.target;
      if (!t || !(t instanceof Element)) return;
      if (t.closest('textarea, button, a, [role="button"]')) return;
      if (!t.closest('.form-card')) return;
      if (t.tagName !== 'INPUT') return;
      e.preventDefault();
      calcBtn.click();
    });

    // When results appear, keep the answer visible on small screens.
    const scroll = function () {
      // The on-load result is not a user action: never scroll the page for it.
      if (results.dataset.vmAuto === '1') { delete results.dataset.vmAuto; return; }
      if (!results.classList.contains('show')) return;
      if (window.innerWidth > 768) return;
      const rect = results.getBoundingClientRect();
      const mostlyVisible = rect.top >= 0 && rect.bottom <= (window.innerHeight || 0);
      if (mostlyVisible) return;
      results.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    new MutationObserver(scroll).observe(results, { attributes: true, attributeFilter: ['class'] });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', enhanceCalculatorUx);
  } else {
    enhanceCalculatorUx();
  }

  initSaveSemantics();
  prefillFromSnapshot().catch(function () { /* prefill is a convenience only */ });

  window.VMCalcShare = {
    ready,
    canSave,
    saveRun,
    loadRun,
    registerPrefill,
    applyToPlan,
    replaceSnapshot,
    attachSave,
    attachApply,
    prefillFromSnapshot,
    setStatus
  };
})();
