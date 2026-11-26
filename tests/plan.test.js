(async function () {
  const results = [];
  async function check(name, fn) {
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail: detail || '' });
    } catch (e) {
      results.push({ name, ok: false, detail: e.message });
    }
  }
  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }
  function eq(actual, expected) {
    if (actual !== expected) throw new Error('Expected ' + expected + ', got ' + actual);
    return actual + ' === ' + expected;
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = function () { reject(new Error('Could not load ' + src)); };
      document.body.appendChild(script);
    });
  }

  const store = { goals: [], snapshots: [] };
  let idCounter = 0;
  function nextId(prefix) { return prefix + '-' + (++idCounter); }

  window.DataProvider = {
    async getLatestSnapshot() { return store.snapshots[store.snapshots.length - 1] || null; },
    async listGoals() { return store.goals.slice(); },
    async saveGoal(goal) {
      const copy = Object.assign({}, goal);
      if (!copy.id) copy.id = nextId('goal');
      const index = store.goals.findIndex((g) => g.id === copy.id);
      if (index >= 0) store.goals[index] = copy;
      else store.goals.push(copy);
      return Object.assign({}, copy);
    },
    async deleteSnapshot(id) {
      store.snapshots = store.snapshots.filter((s) => s.id !== id);
    },
    async saveSnapshot(snapshot) {
      const copy = Object.assign({}, snapshot, { id: nextId('snap') });
      store.snapshots.push(copy);
      return Object.assign({}, copy);
    }
  };

  window.Analytics = {
    calls: [],
    async capture(type, payload) { this.calls.push({ type, payload }); return { id: 'event' }; }
  };

  await check('fresh baseline uses local date math and defaults', async function () {
    await window.VMPlan.saveBaseline({
      income: '120000', period: 'annual', dob: '1990-05-15', expenses: '23456'
    });
    const snap = store.snapshots[0];
    const goal = store.goals.find((g) => g.kind === 'fire');
    ok(snap.inputs.income === 10000, 'annual income was not divided by 12');
    ok(snap.inputs.grossIncome === 120000, 'gross income was not kept');
    ok(snap.inputs.incomePeriod === 'annual', 'income period metadata for edit prefill was lost');
    ok(snap.inputs.expenses === 23456, 'expense step value was lost');
    ok(snap.inputs.age === window.VMPlan.ageFromDob('1990-05-15'), 'age was not derived from DOB');
    ok(goal.targetAge === 60 && goal.riskProfile === 'conservative', 'defaults missing');
    ok(snap.fireGoalId === goal.id, 'snapshot is not linked to its goal');
    return 'monthly income ' + snap.inputs.income;
  });

  await check('annual onboarding shows one monthly figure in overview and plan summary', async function () {
    // Both dashboard consumers are loaded from their real source so the test
    // exercises the saved-snapshot contract, not a copied formula.
    await loadScript('../assets/js/dashboard-overview.js');
    const result = await window.VMPlan.saveBaseline({
      income: '120000', period: 'annual', dob: '1990-05-15', expenses: '23456'
    });
    const overview = window.VMOverviewMath.monthlyBaseline({ inputs: result.inputs });
    const planSummary = window.VMPlan.savedMonthlyIncome(result.inputs);
    eq(overview.income, 10000);
    eq(planSummary, 10000);
    ok(overview.income === planSummary, 'overview and plan summary disagree');
    eq(result.inputs.incomePeriod, 'annual');
    return '₹10,000/month in both views from ₹1,20,000 annual input';
  });

  await check('editing preserves calculator-customised fields and linked goal', async function () {
    const original = store.goals.find((g) => g.kind === 'fire');
    Object.assign(original, {
      targetAge: 55, inflation: 7, expectedReturn: 9, swr: 3.5,
      lifestyle: 'lean', partTimeIncome: 10000, riskProfile: 'aggressive'
    });
    await window.DataProvider.saveGoal(original);
    await window.DataProvider.saveGoal({
      id: nextId('goal'), kind: 'fire', name: 'Other FIRE goal', targetAge: 70
    });

    const snap = store.snapshots[0];
    Object.assign(snap.inputs, {
      corpus: 500000, desiredMonthlySavings: 25000, taxRegime: 'new',
      deductions: { eightyC: 15000 }
    });

    await window.VMPlan.saveBaseline({
      income: '90000', period: 'monthly', dob: '1985-02-01', expenses: '28000'
    });
    const updated = store.snapshots[0];
    const goal = store.goals.find((g) => g.id === original.id);
    ok(store.snapshots.length === 1, 'edit created an extra snapshot');
    ok(updated.fireGoalId === original.id, 'linked goal was ignored');
    ok(goal.targetAge === 55 && goal.inflation === 7 && goal.expectedReturn === 9, 'goal assumptions lost');
    ok(goal.swr === 3.5 && goal.lifestyle === 'lean' && goal.partTimeIncome === 10000, 'goal details lost');
    ok(updated.inputs.corpus === 500000, 'corpus was reset');
    ok(updated.inputs.desiredMonthlySavings === 25000, 'desired savings was reset');
    ok(updated.inputs.taxRegime === 'new', 'tax regime was reset');
    ok(updated.inputs.deductions.eightyC === 15000, 'deductions were reset');
    ok(updated.inputs.grossIncome === 90000 && updated.inputs.incomePeriod === 'monthly', 'income fields mismatch');
    return 'preserved linked goal ' + goal.id;
  });

  await check('insight write failure does not fail the save', async function () {
    const originalCapture = window.Analytics.capture;
    window.Analytics.capture = async function () { throw new Error('insight storage blocked'); };
    try {
      const result = await window.VMPlan.saveBaseline({
        income: '75000', period: 'monthly', dob: '1990-05-15', expenses: '30000'
      });
      ok(result.snapshot && store.snapshots.length === 1, 'snapshot was not saved');
      return 'saved despite analytics error';
    } finally {
      window.Analytics.capture = originalCapture;
    }
  });

  await check('validation rejects impossible values', async function () {
    let rejected = 0;
    for (const values of [
      { income: '0', period: 'monthly', dob: '1990-05-15', expenses: '1000' },
      { income: '1000', period: 'monthly', dob: '2015-01-01', expenses: '1000' },
      { income: '1000', period: 'weekly', dob: '1990-05-15', expenses: '1000' }
    ]) {
      try { await window.VMPlan.saveBaseline(values); } catch (e) { rejected += 1; }
    }
    return ok(rejected === 3, 'invalid input was accepted');
  });

  await check('saved-run replacement writes before deleting the old snapshot', async function () {
    await loadScript('../assets/js/calculator-runs.js');
    const oldSnap = store.snapshots[store.snapshots.length - 1];
    const originalSave = window.DataProvider.saveSnapshot;
    const originalDelete = window.DataProvider.deleteSnapshot;
    const events = [];
    window.DataProvider.saveSnapshot = async function (snapshot) {
      events.push('save');
      return originalSave.call(this, snapshot);
    };
    window.DataProvider.deleteSnapshot = async function (id) {
      events.push('delete');
      return originalDelete.call(this, id);
    };
    try {
      const replacement = Object.assign({}, oldSnap, { month: '2026-12' });
      const saved = await window.VMCalcShare.replaceSnapshot(replacement);
      eq(events.join(','), 'save,delete');
      ok(saved.id !== oldSnap.id, 'replacement id was not returned');
      ok(store.snapshots.some((s) => s.id === saved.id), 'new snapshot was not stored');
      ok(!store.snapshots.some((s) => s.id === oldSnap.id), 'old snapshot survived cleanup');

      // Cleanup is best-effort: a blocked delete must not undo a durable save.
      window.DataProvider.deleteSnapshot = async function () {
        throw new Error('delete blocked');
      };
      const savedAgain = await window.VMCalcShare.replaceSnapshot(
        Object.assign({}, saved, { month: '2027-01' })
      );
      ok(store.snapshots.some((s) => s.id === savedAgain.id), 'save was lost after cleanup failed');
      return 'save → delete, cleanup failure kept the replacement';
    } finally {
      window.DataProvider.saveSnapshot = originalSave;
      window.DataProvider.deleteSnapshot = originalDelete;
    }
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
