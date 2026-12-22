// account-add.js — focused, signed-in "add one thing" page. It reuses the
// existing encrypted DataProvider stores and returns to the matching dashboard
// section; no balance shortcuts or statement writes happen here.

(function () {
  'use strict';

  const TYPES = {
    'home-loan': { label: 'Home loan', kind: 'loan', loanType: 'home', anchor: 'loansSection' },
    'other-loan': { label: 'Other loan', kind: 'loan', loanType: 'personal', anchor: 'loansSection' },
    bank: { label: 'Bank account', kind: 'account', accountType: 'bank', anchor: 'accountsSection' },
    // A cash wallet is an account (it counts toward runway and safe-to-spend).
    // `cash` below stays a holding type for older links into Investments.
    'cash-account': { label: 'Cash', kind: 'account', accountType: 'cash', anchor: 'accountsSection' },
    credit: { label: 'Credit card', kind: 'account', accountType: 'credit', anchor: 'accountsSection' },
    equity: { label: 'Equity & funds', kind: 'holding', anchor: 'holdingsSection' },
    debt: { label: 'Debt & deposits', kind: 'holding', anchor: 'holdingsSection' },
    elss: { label: 'ELSS', kind: 'holding', anchor: 'holdingsSection' },
    epf: { label: 'EPF / PF', kind: 'holding', anchor: 'holdingsSection' },
    ppf: { label: 'PPF', kind: 'holding', anchor: 'holdingsSection' },
    nps: { label: 'NPS', kind: 'holding', anchor: 'holdingsSection' },
    gold: { label: 'Gold', kind: 'holding', anchor: 'holdingsSection' },
    cash: { label: 'Cash holding', kind: 'holding', anchor: 'holdingsSection' },
    other: { label: 'Other asset', kind: 'holding', anchor: 'holdingsSection' }
  };

  const ready = (async function () {
    if (window.AppReady) return await window.AppReady;
    return false;
  })();

  const $ = (id) => document.getElementById(id);
  let currentConfig = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function showError(message, fieldId) {
    $('addError').textContent = message || '';
    if (fieldId) {
      const field = $(fieldId);
      if (field) field.focus();
    }
  }

  function activeSymbol() {
    // Stored money is always INR, so the field suffix must not follow the
    // display-currency selector (that only changes calculator inputs/outputs).
    return '₹';
  }

  function setSuffixes() {
    document.querySelectorAll('[data-suffix]').forEach((el) => { el.dataset.suffix = activeSymbol(); });
    if ($('addSub')) $('addSub').textContent = addSubText(currentConfig);
  }

  function addSubText(config) {
    if (!config) return '';
    if (config.prefilled) {
      return 'Prefilled from your saved calculator run. Check the numbers, then save.';
    }
    if (config.kind === 'loan') {
      return 'Track the outstanding amount and EMI in your encrypted dashboard.';
    }
    if (config.kind === 'account') return 'Add an account balance to your net worth.';
    return 'Record what you own. Current value can stay at ' + activeSymbol() + '0 until you update it.';
  }

  // A saved Planner run can fill this form, but it never saves on its own: the
  // numbers are ordinary editable fields and the user still submits.
  async function prefillFromRun(id, key, config) {
    if (!id || config.kind !== 'loan' || !window.DataProvider) return false;
    let run = null;
    try {
      run = await window.DataProvider.getRun(id);
    } catch (e) {
      return false;
    }
    if (!run || run.tool !== key) return false;
    const inputs = run.inputs || {};
    const outputs = run.outputs || {};
    const principal = Number(inputs.principal);
    const rate = Number(inputs.annualRate);
    const months = key === 'home-loan'
      ? Math.round((Number(inputs.years) || 0) * 12)
      : Math.round(Number(inputs.months) || 0);
    const emi = Number(outputs.monthlyEmi);
    if (principal > 0) $('addPrincipal').value = Math.round(principal);
    if (Number.isFinite(rate) && rate >= 0) $('addRate').value = rate;
    if (months > 0) $('addMonths').value = months;
    if (inputs.startDate) $('addStart').value = inputs.startDate;
    if (emi > 0) $('addEmi').value = Math.round(emi);
    if (!$('addName').value) $('addName').value = config.label;
    config.prefilled = true;
    $('addSub').textContent = addSubText(config);
    return true;
  }

  (async function init() {
    if ((await ready) !== true) return;

    const key = new URLSearchParams(window.location.search).get('type') || '';
    const config = TYPES[key];
    if (!config) {
      // No type (or an unknown one) is a normal entry point, not an error:
      // offer the item types instead of dead-ending on "Unknown item".
      $('addTitle').textContent = 'What do you want to add?';
      $('addSub').textContent = 'Choose an item to record it in your encrypted dashboard.';
      $('addForm').hidden = true;
      $('addChooser').hidden = false;
      $('addChooser').querySelector('a').focus();
      return;
    }

    currentConfig = config;
    setSuffixes();
    if (window.VittiCurrency) window.VittiCurrency.onChange(setSuffixes);
    $('addTitle').textContent = 'Add ' + config.label;
    $('addName').placeholder = config.kind === 'holding'
      ? 'e.g. Nifty 50 Index Fund'
      : config.kind === 'loan' ? 'e.g. ' + config.label : 'e.g. HDFC Savings';

    ['loanFields', 'accountFields', 'holdingFields'].forEach((id) => { $(id).hidden = true; });
    if (config.kind === 'loan') $('loanFields').hidden = false;
    if (config.kind === 'account') $('accountFields').hidden = false;
    if (config.kind === 'holding') $('holdingFields').hidden = false;

    $('cancelBtn').href = '../index.html#' + config.anchor;

    const runId = new URLSearchParams(window.location.search).get('run');
    if (runId) await prefillFromRun(runId, key, config);

    $('addForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      showError('');
      const name = $('addName').value.trim();
      if (!name) {
        showError(config.kind === 'account' ? 'Please enter an account name.' : 'Please enter a name.', 'addName');
        return;
      }

      const record = { name };
      if (config.kind === 'holding') {
        const invested = Number($('addInvested').value || 0);
        const currentRaw = $('addCurrent').value;
        const current = currentRaw === '' ? 0 : Number(currentRaw);
        if (!Number.isFinite(invested) || invested < 0) {
          showError('Amount invested cannot be negative.', 'addInvested');
          return;
        }
        if (!Number.isFinite(current) || current < 0) {
          showError('Current value cannot be negative.', 'addCurrent');
          return;
        }
        Object.assign(record, {
          type: key, invested, currentValue: current, note: $('addNote').value.trim()
        });
      } else if (config.kind === 'loan') {
        const principal = Number($('addPrincipal').value);
        const rate = $('addRate').value === '' ? 0 : Number($('addRate').value);
        const months = Number($('addMonths').value);
        const emi = $('addEmi').value === '' ? 0 : Number($('addEmi').value);
        if (!Number.isFinite(principal) || principal <= 0) {
          showError('Enter an outstanding amount greater than zero.', 'addPrincipal');
          return;
        }
        if (!Number.isFinite(rate) || rate < 0) {
          showError('Interest rate cannot be negative.', 'addRate');
          return;
        }
        if (!Number.isFinite(months) || months <= 0) {
          showError('Enter the number of months remaining.', 'addMonths');
          return;
        }
        if (!Number.isFinite(emi) || emi < 0) {
          showError('Monthly EMI cannot be negative.', 'addEmi');
          return;
        }
        Object.assign(record, {
          kind: 'loan',
          loanType: config.loanType,
          principal,
          annualRate: rate,
          monthsRemaining: Math.floor(months),
          monthlyEmi: emi,
          startDate: $('addStart').value
        });
      } else {
        const balance = $('addBalance').value === '' ? 0 : Number($('addBalance').value);
        if (!Number.isFinite(balance)) {
          showError('Enter a valid balance.', 'addBalance');
          return;
        }
        Object.assign(record, { type: config.accountType, balance });
      }

      const button = $('saveBtn');
      button.disabled = true;
      button.textContent = 'Saving…';
      try {
        if (config.kind === 'holding') await window.DataProvider.saveHolding(record);
        else if (config.kind === 'loan') await window.DataProvider.saveLoan(record);
        else await window.DataProvider.saveAccount(record);
        window.location.href = '../index.html#' + config.anchor;
      } catch (e) {
        showError(e.message || 'Could not save this item.');
        button.disabled = false;
        button.textContent = 'Save to dashboard';
      }
    });
  })();
})();
