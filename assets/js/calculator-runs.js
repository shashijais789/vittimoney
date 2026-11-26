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

  // Save is the single persistence action. Calculate only renders results; this
  // handler saves the inputs locally and, for a signed-in profile, stores the
  // run as an encrypted record so it can be reopened from the dashboard.
  async function attachSave(options) {
    const button = document.getElementById(options.buttonId || 'saveBtn');
    if (!button) return;
    button.addEventListener('click', async function () {
      const originalText = button.textContent;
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
        if (saved) window.dispatchEvent(new CustomEvent('vm:runs-changed'));
        setStatus(
          document.getElementById(options.statusId),
          saved ? (options.savedMessage || 'Saved to your dashboard.') : 'Saved inputs on this device.'
        );
        if (options.showSaved) options.showSaved();
      } catch (e) {
        setStatus(document.getElementById(options.statusId), e.message || 'Could not save this calculation.');
      } finally {
        button.disabled = false;
        button.textContent = originalText;
      }
    });
  }

  async function attachApply(options) {
    const button = document.getElementById(options.buttonId);
    if (!button) return;
    button.addEventListener('click', async function () {
      const state = await ready;
      if (!signedIn(state)) {
        const target = window.location.pathname + window.location.search + window.location.hash;
        window.location.href = (window.VM_BASE || './') + 'login/index.html?redirect=' + encodeURIComponent(target);
        return;
      }
      const run = options.getRun ? options.getRun() : null;
      if (!run) {
        setStatus(document.getElementById(options.statusId), 'Run Calculate first.');
        return;
      }
      if (!window.confirm('Apply these results to your dashboard plan? Existing plan inputs will be updated.')) return;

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
    setStatus
  };
})();
