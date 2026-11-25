// account-add.js — focused, signed-in "add one thing" page. It reuses the
// existing encrypted DataProvider stores and returns to the matching dashboard
// section; no balance shortcuts or statement writes happen here.

(function () {
  'use strict';

  const TYPES = {
    'home-loan': { label: 'Home loan', kind: 'loan', loanType: 'home', anchor: 'loansSection' },
    'other-loan': { label: 'Other loan', kind: 'loan', loanType: 'personal', anchor: 'loansSection' },
    bank: { label: 'Bank account', kind: 'account', accountType: 'bank', anchor: 'accountsSection' },
    equity: { label: 'Equity & funds', kind: 'holding', anchor: 'holdingsSection' },
    debt: { label: 'Debt & deposits', kind: 'holding', anchor: 'holdingsSection' },
    elss: { label: 'ELSS', kind: 'holding', anchor: 'holdingsSection' },
    epf: { label: 'EPF / PF', kind: 'holding', anchor: 'holdingsSection' },
    ppf: { label: 'PPF', kind: 'holding', anchor: 'holdingsSection' },
    nps: { label: 'NPS', kind: 'holding', anchor: 'holdingsSection' },
    gold: { label: 'Gold', kind: 'holding', anchor: 'holdingsSection' },
    cash: { label: 'Cash', kind: 'holding', anchor: 'holdingsSection' },
    other: { label: 'Other', kind: 'holding', anchor: 'holdingsSection' }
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
    return window.VittiCurrency ? window.VittiCurrency.symbol : '₹';
  }

  function setSuffixes() {
    document.querySelectorAll('[data-suffix]').forEach((el) => { el.dataset.suffix = activeSymbol(); });
    if ($('addSub')) $('addSub').textContent = addSubText(currentConfig);
  }

  function addSubText(config) {
    if (!config) return '';
    if (config.kind === 'loan') {
      return 'Track the outstanding amount and EMI in your encrypted dashboard.';
    }
    if (config.kind === 'account') return 'Add an account balance to your net worth.';
    return 'Record what you own. Current value can stay at ' + activeSymbol() + '0 until you update it.';
  }

  (async function init() {
    if ((await ready) !== true) return;

    const key = new URLSearchParams(window.location.search).get('type') || '';
    const config = TYPES[key];
    if (!config) {
      $('addTitle').textContent = 'Unknown item';
      $('addSub').textContent = 'This add link is not recognised. Return to your dashboard and choose an item again.';
      $('addForm').hidden = true;
      showError('Unknown add type.');
      return;
    }

    currentConfig = config;
    setSuffixes();
    if (window.VittiCurrency) window.VittiCurrency.onChange(setSuffixes);
    $('addTitle').textContent = 'Add ' + config.label;
    $('addName').placeholder = config.kind === 'holding'
      ? 'e.g. Nifty 50 Index Fund'
      : config.kind === 'loan' ? 'e.g. Home loan' : 'e.g. HDFC Savings';

    ['loanFields', 'accountFields', 'holdingFields'].forEach((id) => { $(id).hidden = true; });
    if (config.kind === 'loan') $('loanFields').hidden = false;
    if (config.kind === 'account') $('accountFields').hidden = false;
    if (config.kind === 'holding') $('holdingFields').hidden = false;

    $('cancelBtn').href = '../index.html#' + config.anchor;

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
