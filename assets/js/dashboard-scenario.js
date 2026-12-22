// dashboard-scenario.js — local what-if projections for the encrypted snapshot.
// Reads records through DataProvider only; the simulator does the finance math
// and this module only renders its result. No network, no storage writes.

(function () {
  'use strict';

  const DASH = '—';
  const DEFAULTS = Object.freeze({ extraSip: 5000, retireAge: 55, raise: 10 });
  const COLORS = ['sim-series-1', 'sim-series-2', 'sim-series-3', 'sim-series-4'];
  const CONTROLS = Object.freeze({
    simExtraSip: { label: 'Extra monthly investment', fallback: DEFAULTS.extraSip, min: 0, max: 1e9 },
    simRetireAge: { label: 'Retirement age', fallback: DEFAULTS.retireAge, min: 18, max: 100, integer: true },
    simRaise: { label: 'Raise percent', fallback: DEFAULTS.raise, min: 0, max: 100 }
  });
  let announcedControlNotes = [];

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function mergeNotes(notes) {
    const merged = announcedControlNotes.slice();
    notes.forEach((note) => {
      if (merged.indexOf(note) === -1) merged.push(note);
    });
    return merged;
  }

  // Correct on blur as well as Run so the visible value and the calculation
  // cannot diverge while the user is still looking at the controls.
  function applyControlCorrections() {
    const corrections = normalizeControls();
    announcedControlNotes = corrections.length ? mergeNotes(corrections) : [];
    const error = document.getElementById('simError');
    if (error) error.textContent = announcedControlNotes.join(' ');
  }

  function money(value) {
    const safe = num(value);
    if (window.VittiCurrency && typeof window.VittiCurrency.formatINR === 'function') {
      return window.VittiCurrency.formatINR(safe, { digits: 0 });
    }
    return '₹' + safe.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  function shortMoney(value) {
    const n = num(value);
    const abs = Math.abs(n);
    if (abs >= 1e7) return '₹' + (n / 1e7).toFixed(1) + 'Cr';
    if (abs >= 1e5) return '₹' + (n / 1e5).toFixed(1) + 'L';
    if (abs >= 1e3) return '₹' + Math.round(n / 1e3) + 'k';
    return '₹' + Math.round(n);
  }

  // Clamp in the visible field as well as the calculation: a projection must
  // never silently differ from the number the user can see.
  function normalizeControls() {
    const messages = [];
    Object.keys(CONTROLS).forEach(function (id) {
      const meta = CONTROLS[id];
      const input = document.getElementById(id);
      if (!input) return;
      const raw = String(input.value).trim();
      let value = meta.fallback;
      if (raw && Number.isFinite(Number(raw))) value = Number(raw);
      let clamped = Math.min(meta.max, Math.max(meta.min, value));
      if (meta.integer) clamped = Math.round(clamped);
      const text = String(clamped);
      if (input.value !== text) input.value = text;
      if (raw && Number(raw) !== clamped) {
        messages.push(meta.label + ' was set to ' + text + '.');
      }
    });
    return messages;
  }

  function loanEmi(loan) {
    const supplied = num(loan && (loan.monthlyEmi != null ? loan.monthlyEmi : loan.emi));
    if (supplied > 0) return supplied;
    const principal = num(loan && (loan.principal || loan.amount || 0));
    const months = Math.floor(num(loan && (loan.monthsRemaining || loan.months
      || loan.tenureMonths || (Number(loan.years) > 0 ? Number(loan.years) * 12 : 0))));
    if (!(principal > 0) || !(months > 0)) return 0;
    if (!window.VMFinance || typeof window.VMFinance.emi !== 'function') return 0;
    return num(window.VMFinance.emi({
      principal,
      annualRate: num(loan.rate || loan.interestRate || loan.annualRate),
      months
    }).monthlyEmi);
  }

  // Same rule as the Overview and Planning cards: recorded investments count
  // toward the FIRE corpus; a larger typed snapshot corpus is kept.
  function recordedCorpus(holdings) {
    return (Array.isArray(holdings) ? holdings : []).reduce((sum, h) => {
      const current = num(h && h.currentValue);
      return sum + (current > 0 ? current : Math.max(0, num(h && h.invested)));
    }, 0);
  }

  function buildInput(snapshot, goals, loans, sips, controls, holdings) {
    const inputs = (snapshot && snapshot.inputs) || {};
    const linked = snapshot && snapshot.fireGoalId
      ? goals.find((goal) => goal.id === snapshot.fireGoalId && goal.kind === 'fire')
      : null;
    const goal = linked || goals.find((candidate) => candidate.kind === 'fire') || {};
    const finance = window.VMFinance;

    const monthlyIncome = window.VMPlan
      ? window.VMPlan.savedMonthlyIncome(inputs)
      : num(inputs.income);
    const fromDob = window.VMPlan && inputs.dob ? window.VMPlan.ageFromDob(inputs.dob) : NaN;
    const age = Number.isFinite(fromDob) ? fromDob : (num(inputs.age) || 30);
    const targetAge = num(inputs.targetAge || goal.targetAge) || 60;
    const expenses = Math.max(0, num(inputs.expenses));
    const corpus = Math.max(0, num(inputs.corpus), recordedCorpus(holdings));
    const inflation = num(goal.inflation != null ? goal.inflation : 6);
    const expectedReturn = num(goal.expectedReturn != null ? goal.expectedReturn : 8);
    const swr = num(goal.swr != null ? goal.swr : 4);
    const lifestyle = goal.lifestyle || 'standard';
    const partTimeIncome = num(goal.partTimeIncome);
    const salaried = inputs.salaried !== false;
    const deductions = inputs.deductions || {};
    const emiOutflow = (Array.isArray(loans) ? loans : []).reduce((sum, loan) => {
      const emi = loanEmi(loan);
      return sum + (emi > 0 ? emi : 0);
    }, 0);

    let tax = { tax: 0, netMonthly: monthlyIncome, regime: 'auto', effectiveRate: 0 };
    let cash = { actualSavings: monthlyIncome - expenses - emiOutflow, savingsRate: 0 };
    if (finance && typeof finance.tax === 'function' && typeof finance.cashflow === 'function') {
      tax = finance.tax({
        annualIncome: monthlyIncome * 12,
        salaried,
        deductions,
        regime: 'auto'
      });
      cash = finance.cashflow({
        grossMonthlyIncome: monthlyIncome,
        taxResult: tax,
        actualMonthlyExpenses: expenses,
        emiOutflow,
        desiredMonthlySavings: 0
      });
    }

    // Saved SIP records are historical plans, not additive contributions.
    // Mirror the dashboard's Planned SIP display and reuse one positive record.
    const savedSip = (Array.isArray(sips) ? sips : [])
      .find((sip) => num(sip && sip.amount) > 0);
    const monthlySip = savedSip
      ? num(savedSip.amount)
      : Math.max(0, num(cash.actualSavings));
    const sipSource = savedSip ? 'saved SIP' : 'current surplus';

    return {
      input: {
        // Aliases keep the reducer compatible with both the finance-style
        // names and the simulator's own assumption vocabulary.
        monthlyIncome,
        annualIncome: monthlyIncome * 12,
        grossMonthlyIncome: monthlyIncome,
        age,
        currentAge: age,
        dob: inputs.dob || '',
        targetAge,
        retirementAge: controls.retireAge,
        retireAge: controls.retireAge,
        retireAtAge: controls.retireAge,
        monthlyExpenses: expenses,
        expenses,
        currentCorpus: corpus,
        corpus,
        inflation,
        expectedReturn,
        swr,
        lifestyle,
        partTimeIncome,
        salaried,
        deductions,
        emiOutflow,
        monthlySip,
        extraSip: controls.extraSip,
        extraMonthlySip: controls.extraSip,
        raise: controls.raise,
        raisePercent: controls.raise
      },
      sipSource,
      targetAge,
      retireAge: controls.retireAge,
      raise: controls.raise
    };
  }

  function metric(key, label, value, className) {
    return '<li class="sim-metric" data-metric="' + escapeHtml(key) + '">' +
      '<span class="sim-metric-label">' + escapeHtml(label) + '</span>' +
      '<span class="sim-metric-value' + (className ? ' ' + className : '') + '">' +
      escapeHtml(value) + '</span></li>';
  }

  // Targets are in future rupees at each scenario's own retirement age, so an
  // earlier age looks "cheaper" only because fewer years of inflation apply.
  // Deflating to today's money shows the like-for-like figure.
  function todaysMoney(amount, targetAge, inputs) {
    const opts = inputs || {};
    const years = num(targetAge) - num(opts.currentAge);
    const inflation = num(opts.inflation);
    if (!(years > 0) || !(inflation > 0)) return num(amount);
    return num(amount) / Math.pow(1 + inflation / 100, years);
  }

  function scenarioCard(scenario, index, inputs) {
    const row = scenario || {};
    const values = row.projectedValue || {};
    const badge = row.achievable
      ? '<span class="sim-badge">On track</span>'
      : '<span class="sim-badge sim-badge-warn">Below target</span>';
    const targetAge = row.targetAge == null ? DASH : String(num(row.targetAge));
    // No projected age means the target is not reached within the horizon:
    // say that instead of showing a bare dash.
    const projectedAge = row.projectedAge == null
      ? (row.targetAge == null ? 'Not reached' : 'Not by ' + String(num(row.targetAge)))
      : String(num(row.projectedAge));
    const shortfall = num(row.shortfall) > 0 ? money(row.shortfall) : 'None';

    return '<article class="sim-card" data-scenario="' + escapeHtml(row.id || 'scenario-' + index) + '">' +
      '<h3 class="sim-card-title">' + escapeHtml(row.label || row.id || 'Scenario ' + (index + 1)) + badge + '</h3>' +
      '<p class="sim-card-desc">' + escapeHtml(row.description || '') + '</p>' +
      '<ul class="sim-metrics" role="list">' +
        metric('targetAge', 'Target age', targetAge) +
        metric('target', 'Target corpus', money(row.target)) +
        metric('targetToday', 'Target in today’s money', money(todaysMoney(row.target, row.targetAge, inputs))) +
        metric('monthlySip', 'Monthly SIP', money(row.monthlySip) + '/mo') +
        metric('requiredSip', 'SIP needed', money(row.requiredSip) + '/mo') +
        metric('projectedValue', 'Projected value', money(values.base)) +
        metric('range', 'Return range', money(values.low) + ' – ' + money(values.high)) +
        metric('projectedAge', 'Target reached at age', projectedAge) +
        metric('netMonthly', 'Net monthly', money(row.tax && row.tax.netMonthly)) +
        metric('shortfall', 'Gap at target', shortfall) +
      '</ul></article>';
  }

  function uniqueNotes(groups) {
    const notes = [];
    (Array.isArray(groups) ? groups : []).forEach((group) => {
      (Array.isArray(group) ? group : []).forEach((value) => {
        const text = value == null ? '' : String(value);
        if (text && notes.indexOf(text) === -1) notes.push(text);
      });
    });
    return notes;
  }

  function notesHtml(scenarios) {
    const notes = uniqueNotes(scenarios.map((scenario) => scenario && scenario.notes));
    if (!notes.length) return '';
    return '<ul class="sim-notes" aria-label="Projection assumptions">' +
      notes.map((note) => '<li>' + escapeHtml(note) + '</li>').join('') + '</ul>';
  }

  function warningsHtml(result) {
    const notes = uniqueNotes([result && result.warnings]);
    if (!notes.length) return '';
    return '<div role="status" aria-live="polite">' +
      '<ul class="sim-warnings" aria-label="Scenario notes">' +
      notes.map((note) => '<li>' + escapeHtml(note) + '</li>').join('') +
      '</ul></div>';
  }

  function chartHtml(result, scenarios) {
    const fan = (result && result.fan) || {};
    const years = Array.isArray(fan.years) ? fan.years.map(Number).filter(Number.isFinite) : [];
    const series = Array.isArray(fan.series) ? fan.series : [];
    if (!years.length || !series.length) return '';

    const width = 720;
    const height = 260;
    const left = 76;
    const right = 18;
    const top = 16;
    const bottom = 34;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const target = num(result.summary && result.summary.baselineTarget);
    const baseline = scenarios.find((scenario) => scenario && scenario.id === 'baseline') || scenarios[0];
    const baselineAge = baseline && baseline.targetAge != null ? num(baseline.targetAge) : null;
    const early = scenarios.find((scenario) => scenario && scenario.id === 'early-retirement');
    const values = [0, target];
    series.forEach((entry) => {
      (Array.isArray(entry.points) ? entry.points : []).forEach((point) => {
        [point.low, point.base, point.high].forEach((value) => {
          if (Number.isFinite(Number(value))) values.push(Number(value));
        });
      });
    });
    let min = Math.min.apply(null, values);
    let max = Math.max.apply(null, values);
    if (max - min < 1) max = min + 1;
    const x = (year) => left + ((year - years[0]) / (years[years.length - 1] - years[0] || 1)) * plotWidth;
    const y = (value) => top + (1 - (num(value) - min) / (max - min)) * plotHeight;

    let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" ' +
      'aria-labelledby="simChartTitle simChartDesc">' +
      '<title id="simChartTitle">Scenario projection fan chart</title>' +
      '<desc id="simChartDesc">Projection bands show a ±2 percentage point return band around each ' +
      'scenario base line. ' + scenarios.length + ' scenarios are shown. The dashed line is the baseline ' +
      'target' + (baselineAge != null ? ' at age ' + baselineAge : '') + '. Scenario targets can differ, ' +
      'and a line flattens after that scenario reaches its own target age. This is a planning estimate, ' +
      'not a probability forecast.</desc>';

    for (let tick = 0; tick <= 4; tick += 1) {
      const value = min + ((max - min) * tick) / 4;
      const lineY = y(value);
      svg += '<line class="sim-grid-line" x1="' + left + '" y1="' + lineY + '" x2="' +
        (width - right) + '" y2="' + lineY + '" />';
      svg += '<text class="sim-axis-label" x="4" y="' + (lineY + 3) + '">' +
        escapeHtml(shortMoney(value)) + '</text>';
    }
    svg += '<line class="sim-zero-line" x1="' + left + '" y1="' + y(0) + '" x2="' +
      (width - right) + '" y2="' + y(0) + '" />';
    if (Number.isFinite(target) && target > 0) {
      const targetY = y(target);
      svg += '<line class="sim-target-line" x1="' + left + '" y1="' + targetY + '" x2="' +
        (width - right) + '" y2="' + targetY + '" />';
      svg += '<text class="sim-target-label" x="' + (width - right) + '" y="' +
        Math.max(top + 9, targetY - 5) + '" text-anchor="end">Baseline target @' +
        escapeHtml(baselineAge == null ? DASH : baselineAge) + ' ' +
        escapeHtml(shortMoney(target)) + '</text>';
    }

    series.forEach((entry, index) => {
      const points = Array.isArray(entry.points) ? entry.points : [];
      const forwards = points.filter((point) => Number.isFinite(Number(point.year)))
        .map((point) => x(Number(point.year)) + ',' + y(point.base));
      const highPoints = points.slice().map((point) => x(Number(point.year)) + ',' + y(point.high));
      const lowPoints = points.slice().reverse().map((point) => x(Number(point.year)) + ',' + y(point.low));
      const color = COLORS[index % COLORS.length];
      svg += '<g class="sim-series ' + color + '">';
      if (highPoints.length && lowPoints.length) {
        svg += '<polygon class="sim-band" points="' +
          escapeHtml(highPoints.concat(lowPoints).join(' ')) + '" />';
      }
      if (forwards.length) {
        svg += '<polyline class="sim-base-line" points="' + escapeHtml(forwards.join(' ')) + '" />';
      }
      svg += '</g>';
    });

    const mid = years[Math.floor(years.length / 2)];
    svg += '<text class="sim-axis-label" x="' + left + '" y="' + (height - 10) + '">' +
      'Year ' + escapeHtml(years[0]) + '</text>';
    svg += '<text class="sim-axis-label" x="' + x(mid) + '" y="' + (height - 10) +
      '" text-anchor="middle">' + escapeHtml(mid) + '</text>';
    svg += '<text class="sim-axis-label" x="' + (width - right) + '" y="' + (height - 10) +
      '" text-anchor="end">Year ' + escapeHtml(years[years.length - 1]) + '</text>';
    svg += '</svg>';

    const labels = new Map(scenarios.map((scenario) => [String(scenario && scenario.id), scenario && scenario.label]));
    const legend = '<ul class="sim-legend" aria-label="Scenario colours">' + series.map((entry, index) => {
      const id = String(entry.scenarioId || 'scenario-' + index);
      const color = COLORS[index % COLORS.length];
      return '<li><span class="sim-swatch ' + color + '" aria-hidden="true"></span>' +
        escapeHtml(labels.get(id) || id) + '</li>';
    }).join('') + '</ul>';
    const baselineLabel = baselineAge == null ? 'Baseline target' : 'Baseline target @' + baselineAge;
    const note = 'Scenario targets differ. ' + baselineLabel + ' is the dashed line; lines flatten ' +
      'after each scenario reaches its own target age' +
      (early && early.targetAge != null
        ? '; retiring sooner targets ' + money(early.target) + ' at age ' + num(early.targetAge)
        : '') + '.';
    return '<div class="sim-chart"><p class="dash-card-sub sim-chart-note">' + escapeHtml(note) + '</p>' +
      '<div class="sim-chart-wrap" tabindex="0" role="region" aria-label="Scenario fan chart, scrollable">' +
      svg + '</div>' + legend + '</div>';
  }

  function tableHtml(result) {
    const fan = (result && result.fan) || {};
    const years = Array.isArray(fan.years) ? fan.years : [];
    const series = Array.isArray(fan.series) ? fan.series : [];
    if (!years.length || !series.length) return '';

    const scenarios = Array.isArray(result.scenarios) ? result.scenarios : [];
    const labels = new Map(scenarios.map((scenario) => [String(scenario && scenario.id), scenario && scenario.label]));
    const pointsFor = (entry, year) => (Array.isArray(entry.points) ? entry.points : [])
      .find((point) => Number(point.year) === Number(year)) || {};

    const headers = series.map((entry) => {
      const id = String(entry.scenarioId || 'scenario');
      return '<th scope="col">' + escapeHtml(labels.get(id) || id) + ' value</th>';
    }).join('');
    const rows = years.map((year) => {
      const first = pointsFor(series[0], year);
      const cells = series.map((entry) => '<td class="num">' +
        escapeHtml(money(pointsFor(entry, year).base)) + '</td>').join('');
      return '<tr><th scope="row">' + escapeHtml(year) + '</th>' +
        '<td class="num">' + escapeHtml(first.age == null ? DASH : num(first.age)) + '</td>' +
        cells + '</tr>';
    }).join('');

    return '<details class="sim-data"><summary>Projection data by year</summary>' +
      '<p class="dash-card-sub">Flat values after a scenario target age mean the projection stops ' +
      'there; scenario targets differ.</p>' +
      '<div class="sim-table-wrap" tabindex="0" role="region" aria-label="Yearly projection data, scrollable">' +
      '<table class="sim-table"><caption class="dash-card-sub">Yearly projection data</caption>' +
      '<thead><tr><th scope="col">Year</th><th scope="col">Age</th>' + headers + '</tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div></details>';
  }

  async function refresh() {
    const results = document.getElementById('simResults');
    if (!results) return;
    const summary = document.getElementById('simSummary');
    const error = document.getElementById('simError');
    const button = document.getElementById('simRunBtn');
    const controlNotes = normalizeControls();
    announcedControlNotes = mergeNotes(controlNotes);
    if (error) error.textContent = announcedControlNotes.join(' ');
    if (button) button.disabled = true;

    try {
      const [snapshots, goals, loans, sips, holdings] = await Promise.all([
        window.DataProvider.listBaselineSnapshots(),
        window.DataProvider.listGoals(),
        window.DataProvider.listLoans(),
        window.DataProvider.listSips(),
        window.DataProvider.listHoldings().catch(() => [])
      ]);
      const snapshot = Array.isArray(snapshots) ? snapshots[0] : null;
      if (!snapshot) {
        results.innerHTML = '<p class="empty-state">Set up your money snapshot to run what-if scenarios. ' +
          '<button type="button" class="empty-state-action" data-open-plan-setup>Set up now</button></p>';
        if (summary) summary.textContent = 'Nothing to simulate yet · local only';
        return;
      }

      const valueOf = (id) => num(document.getElementById(id) && document.getElementById(id).value);
      const controls = {
        extraSip: valueOf('simExtraSip'),
        retireAge: valueOf('simRetireAge'),
        raise: valueOf('simRaise')
      };
      const context = buildInput(snapshot, goals || [], loans || [], sips || [], controls, holdings || []);
      const result = await window.VMScenarioSimulator.simulate(context.input);
      if (!result || !Array.isArray(result.scenarios)) throw new Error('Invalid simulator result');

      const scenarios = result.scenarios;
      const summaryData = result.summary || {};
      const earliestAge = summaryData.earliestTargetAge;
      const reached = earliestAge != null && Number.isFinite(Number(earliestAge));
      const present = new Set(scenarios.map((scenario) => scenario && scenario.id));
      const skipped = [
        ['extra-sip', 'Invest more'],
        ['early-retirement', 'Retire sooner'],
        ['raise', 'Get a raise']
      ].filter(([id]) => !present.has(id)).map(([, label]) => label);
      let html = '<div class="sim-grid">' +
        scenarios.map((scenario, index) => scenarioCard(scenario, index, result.inputs)).join('') + '</div>';
      html += notesHtml(scenarios);
      html += warningsHtml(result);
      html += chartHtml(result, scenarios);
      html += tableHtml(result);
      results.innerHTML = html;

      if (summary) {
        const ageText = reached
          ? 'earliest target age ' + Number(earliestAge).toFixed(1).replace(/\.0$/, '')
          : 'no target reached in this horizon';
        summary.textContent = 'Based on ' + scenarios.length + ' scenarios · SIP source: ' +
          context.sipSource + ' · ' + ageText +
          (skipped.length ? ' · skipped: ' + skipped.join(', ') : '') + ' · local only';
      }
    } catch (failure) {
      // Never surface a raw storage or calculation error to the page.
      if (error) error.textContent = 'Scenarios could not be calculated from your saved snapshot.' +
        (announcedControlNotes.length ? ' ' + announcedControlNotes.join(' ') : '');
      if (summary) summary.textContent = 'Unavailable · local only';
      results.innerHTML = '';
    } finally {
      if (button) button.disabled = false;
      document.dispatchEvent(new Event('vm:scenarios-refreshed'));
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !document.getElementById('simResults')) return;

    document.addEventListener('vm:records-changed', refresh);
    const button = document.getElementById('simRunBtn');
    if (button) button.addEventListener('click', refresh);
    ['simExtraSip', 'simRetireAge', 'simRaise'].forEach((id) => {
      const input = document.getElementById(id);
      if (!input) return;
      input.addEventListener('change', applyControlCorrections);
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        applyControlCorrections();
        refresh();
      });
    });
    if (window.VittiCurrency && typeof window.VittiCurrency.onChange === 'function') {
      window.VittiCurrency.onChange(refresh);
    }
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
