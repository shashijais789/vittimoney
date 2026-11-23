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
    ok(snap.inputs.expenses === 23456, 'expense step value was lost');
    ok(snap.inputs.age === window.VMPlan.ageFromDob('1990-05-15'), 'age was not derived from DOB');
    ok(goal.targetAge === 60 && goal.riskProfile === 'conservative', 'defaults missing');
    ok(snap.fireGoalId === goal.id, 'snapshot is not linked to its goal');
    return 'monthly income ' + snap.inputs.income;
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

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
