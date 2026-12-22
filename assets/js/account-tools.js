// account-tools.js — signed-in calculator views and actionable saved runs.
// UI code only reads/writes through DataProvider; runs stay encrypted at rest.

(function () {
  'use strict';

  const TOOLS = Object.freeze({
    'fire-number': { label: 'FIRE number', canApply: true },
    'income-tax': { label: 'Income tax', canApply: true },
    'sip-goal': { label: 'SIP goal planner', canApply: true },
    'home-loan': { label: 'Home loan', canApply: false },
    'other-loan': { label: 'Other loan', canApply: false },
    ppf: { label: 'PPF', canApply: false }
  });
  // Imported runs are encrypted data, not trusted route input. Only exact
  // matches may become links; unknown tools get an inert, generic row.
  const ALLOWED_TOOLS = new Set(Object.keys(TOOLS));

  const ready = (async function () {
    if (window.AppReady) return await window.AppReady;
    return false;
  })();

  let runsById = new Map();

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function symbol() {
    return window.VittiCurrency ? window.VittiCurrency.symbol : '₹';
  }

  function money(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '';
    return symbol() + new Intl.NumberFormat('en-IN', {
      maximumFractionDigits: 0
    }).format(Math.round(Math.abs(n)));
  }

  function prettyDate(value) {
    if (!value) return 'Saved earlier';
    const date = new Date(String(value).slice(0, 10) + 'T00:00:00');
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function toolMeta(tool) {
    if (typeof tool !== 'string' || !ALLOWED_TOOLS.has(tool)) {
      return { label: 'Calculator', canApply: false, known: false };
    }
    return { ...TOOLS[tool], known: true };
  }

  function headline(run) {
    const out = run.outputs || {};
    const value = out.targetAtRetirement != null ? out.targetAtRetirement
      : out.futureValue != null ? out.futureValue
      : out.oldTax != null ? out.oldTax
      : out.total != null ? out.total
      : null;
    if (value != null) return money(value);
    if (out.recommended) return String(out.recommended).replace(/^./, (c) => c.toUpperCase()) + ' regime';
    return 'Saved calculation';
  }

  function setStatus(message) {
    let el = document.getElementById('runsStatus');
    if (!el) {
      el = document.createElement('p');
      el.className = 'dash-card-sub account-status';
      el.id = 'runsStatus';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      const section = document.getElementById('myToolsSection') || document.querySelector('main');
      if (section) section.prepend(el);
    }
    el.textContent = message || '';
  }

  async function renderRuns() {
    const containers = Array.from(document.querySelectorAll('[data-runs-list]'));
    if (!containers.length || (await ready) !== true) return;

    const runs = await window.DataProvider.listRuns();
    runsById = new Map(runs.map((run) => [run.id, run]));
    const openBase = containers[0].dataset.openBase || '';

    containers.forEach((container) => {
      const limit = container.dataset.runsList === 'dashboard' ? 6 : runs.length;
      const shown = runs.slice(0, limit);
      if (!shown.length) {
        container.innerHTML = '<p class="empty-state">No saved runs yet. Open any calculator and click Save; ' +
          'runs you save while signed in will appear here. Apply is available for FIRE, income tax and SIP goal runs.</p>';
        return;
      }
      container.innerHTML = shown.map((run) => {
        const meta = toolMeta(run.tool);
        const id = escapeHtml(run.id);
        const runUrl = meta.known
          ? openBase + run.tool + '/index.html?run=' + encodeURIComponent(run.id)
          : '';
        const href = escapeHtml(runUrl);
        const actions = meta.known
          ? `<a class="outline sm" href="${href}">Open</a>
             ${meta.canApply
               ? `<button class="outline sm" type="button" data-apply-run="${id}">Apply</button>`
               : `<a class="outline sm" href="${href}">Open to apply</a>`}`
          : '<span class="outline sm">Unavailable</span>';
        return `<div class="runs-row" data-run-id="${id}">
          <div>
            <strong>${escapeHtml(meta.label)}</strong>
            <span>${escapeHtml(prettyDate(run.createdAt))} · ${escapeHtml(headline(run))}</span>
          </div>
          <div class="run-actions">
            ${actions}
            <button class="danger sm" type="button" data-delete-run="${id}" aria-label="Delete saved ${escapeHtml(meta.label)} run">Delete</button>
          </div>
          <div class="run-confirm" hidden>
            <span>Delete this saved run? This cannot be undone.</span>
            <button class="danger sm" type="button" data-confirm-delete="${id}">Delete</button>
            <button class="outline sm" type="button" data-cancel-delete="${id}">Cancel</button>
          </div>
        </div>`;
      }).join('');
    });
  }

  document.addEventListener('click', async (event) => {
    const applyBtn = event.target.closest('[data-apply-run]');
    if (applyBtn) {
      const run = runsById.get(applyBtn.dataset.applyRun);
      if (!run || !window.VMCalcShare) return;
      const ok = window.VMModal
        ? await window.VMModal.confirm({ title: 'Apply to plan', message: 'Apply this saved calculation to your dashboard plan?', confirmLabel: 'Apply', danger: false })
        : window.confirm('Apply this saved calculation to your dashboard plan?');
      if (!ok) return;
      applyBtn.disabled = true;
      applyBtn.textContent = 'Applying…';
      try {
        await window.VMCalcShare.applyToPlan(run);
        setStatus(toolMeta(run.tool).label + ' applied to your plan.');
      } catch (e) {
        setStatus(e.message || 'Could not apply this run.');
      } finally {
        applyBtn.disabled = false;
        applyBtn.textContent = 'Apply';
      }
      return;
    }

    const deleteBtn = event.target.closest('[data-delete-run]');
    if (deleteBtn) {
      const row = deleteBtn.closest('[data-run-id]');
      const confirmBox = row && row.querySelector('.run-confirm');
      if (confirmBox) {
        confirmBox.hidden = false;
        const confirm = confirmBox.querySelector('[data-confirm-delete]');
        if (confirm) confirm.focus();
      }
      return;
    }

    const cancelBtn = event.target.closest('[data-cancel-delete]');
    if (cancelBtn) {
      const row = cancelBtn.closest('[data-run-id]');
      const confirmBox = row && row.querySelector('.run-confirm');
      if (confirmBox) confirmBox.hidden = true;
      const trigger = row && row.querySelector('[data-delete-run]');
      if (trigger) trigger.focus();
      return;
    }

    const confirmBtn = event.target.closest('[data-confirm-delete]');
    if (confirmBtn) {
      const id = confirmBtn.dataset.confirmDelete;
      confirmBtn.disabled = true;
      try {
        await window.DataProvider.deleteRun(id);
        runsById.delete(id);
        const row = confirmBtn.closest('[data-run-id]');
        if (row) row.remove();
        if (!document.querySelector('[data-run-id]')) await renderRuns();
        setStatus('Saved run deleted.');
      } catch (e) {
        setStatus(e.message || 'Could not delete this run.');
        confirmBtn.disabled = false;
      }
    }
  });

  // --- Signed-in calculator prefill ---------------------------------------

  function setControl(id, value) {
    if (value == null || value === '') return;
    const el = document.getElementById(id);
    if (!el) return;
    if (el.type === 'radio' || el.type === 'checkbox') el.checked = Boolean(value);
    else el.value = String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const PREFILL = {
    'fire-number': (inputs) => ({
      curAge: inputs.currentAge,
      retAge: inputs.targetAge,
      expenses: inputs.expenses,
      sip: inputs.monthlyInvestment,
      corpus: inputs.corpus,
      partTime: inputs.partTimeIncome,
      infl: inputs.inflation,
      rate: inputs.expectedReturn,
      lsLean: inputs.lifestyle === 'lean',
      lsStd: inputs.lifestyle !== 'lean' && inputs.lifestyle !== 'fat',
      lsFat: inputs.lifestyle === 'fat',
      swr30: Number(inputs.swr) === 3,
      swr325: Number(inputs.swr) === 3.25,
      swr40: Number(inputs.swr) !== 3 && Number(inputs.swr) !== 3.25
    }),
    'income-tax': (inputs) => {
      const form = inputs.form || {};
      const values = {
        empSalaried: inputs.salaried !== false,
        empSelf: inputs.salaried === false,
        cityMetro: form.city !== 'nonmetro',
        cityNonmetro: form.city === 'nonmetro'
      };
      ['gross', 'basic', 'hra', 'allow', 'lta', 'bonus', 'other', 'rent', 'hraExempt',
        'd80c', 'nps', 'health', 'homeLoan', 'eduLoan', 'donation', 'savingsInt', 'otherDed'
      ].forEach((key) => { values[key] = form[key]; });
      return values;
    },
    'sip-goal': (inputs) => ({
      dirGoal: inputs.direction !== 'sip',
      dirSip: inputs.direction === 'sip',
      goal: inputs.direction !== 'sip' ? inputs.target : '',
      sip: inputs.direction === 'sip' ? inputs.monthlySip : '',
      corpus: inputs.corpus,
      years: inputs.months ? Math.round(Number(inputs.months) / 12) : '',
      rate: inputs.annualRate,
      inflOff: !Number(inputs.inflation),
      inflOn: Number(inputs.inflation) > 0,
      inflRate: inputs.inflation
    })
  };

  function addAccountBanner() {
    const tool = document.documentElement.dataset.accountTool || document.body.dataset.accountTool;
    if (!tool || document.getElementById('accountBanner')) return;
    const banner = document.createElement('p');
    banner.className = 'account-banner';
    banner.id = 'accountBanner';
    banner.textContent = 'Signed-in workspace · use Save to store results in your encrypted profile on this device.';
    const main = document.querySelector('main');
    if (main) main.prepend(banner);
  }

  async function initPrefill() {
    const tool = document.documentElement.dataset.accountTool || document.body.dataset.accountTool;
    const id = new URLSearchParams(window.location.search).get('run');
    if (!tool || !id || !window.VMCalcShare || !window.VMCalcShare.registerPrefill) return;

    window.VMCalcShare.registerPrefill((run) => {
      if (run.tool !== tool) throw new Error('That run belongs to a different calculator.');
      const map = PREFILL[tool] ? PREFILL[tool](run.inputs || {}) : {};
      Object.entries(map).forEach(([key, value]) => setControl(key, value));
    });

    try {
      await window.VMCalcShare.loadRun(id);
      const calculate = document.getElementById('calculate');
      if (calculate) calculate.click();
      setStatus('Saved calculation loaded.');
    } catch (e) {
      setStatus(e.message || 'Could not load this saved run.');
    }
  }

  addAccountBanner();
  window.addEventListener('vm:runs-changed', () => { renderRuns().catch(() => {}); });
  // An embedded calculator saves inside its own frame; refresh the list here
  // only for a same-origin message from the Planner's calculator frame.
  window.addEventListener('message', (event) => {
    const sameOrigin = event.origin === window.location.origin ||
      (window.location.protocol === 'file:' && event.origin === 'null');
    if (!sameOrigin) return;
    if (!event.data || event.data.type !== 'vm:runs-changed' ||
        event.data.source !== 'vittimoney-calculator') return;
    const frame = document.getElementById('plannerFrame');
    if (!frame || event.source !== frame.contentWindow) return;
    renderRuns().catch(() => {});
  });
  renderRuns().catch((e) => setStatus(e.message || 'Could not load saved runs.'));
  initPrefill();
})();
