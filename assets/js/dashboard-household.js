// dashboard-household.js — decrypt-only, in-memory household preview.
// Two encrypted backups are decrypted with the passphrases entered here and
// combined by the pure VMHouseholdMerge engine. Only aggregate numbers are
// rendered; no merged record, name, note, secret or identifier is displayed,
// persisted, exported or sent anywhere. This module never writes to storage.

(function () {
  'use strict';

  const FILE_ERROR = 'Choose both encrypted backup files.';
  const SECRET_ERROR = 'Enter the passphrase for each backup.';
  const GENERIC_ERROR = 'Household preview could not be created. Check both files and passphrases, then try again.';
  const READY_STATUS = 'Preview ready · merged in memory only. Nothing was saved, exported or uploaded.';

  const MONEY_FIELDS = [
    ['netWorth', 'Net worth'],
    ['assets', 'Assets'],
    ['liabilities', 'Liabilities'],
    ['bankCash', 'Bank & cash'],
    ['monthlyIncome', 'Monthly income'],
    ['monthlyExpense', 'Monthly expense'],
    ['netCashFlow', 'Net cash flow']
  ];
  const COUNT_FIELDS = [
    ['accountCount', 'Accounts'],
    ['transactionCount', 'Transactions'],
    ['loanCount', 'Loans'],
    ['goalCount', 'Goals'],
    ['holdingCount', 'Holdings'],
    ['duplicateCount', 'Duplicates skipped']
  ];

  // In-memory only. Clear sets every one of these back to null.
  let payloadA = null;
  let payloadB = null;
  let merged = null;
  let previewSeq = 0;

  function el(id) {
    return document.getElementById(id);
  }

  function setText(id, text) {
    const node = el(id);
    if (node) node.textContent = text;
  }

  function safeNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  function formatMoney(value) {
    if (window.VittiCurrency) return window.VittiCurrency.formatINR(safeNumber(value));
    return '\u20B9' + new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(safeNumber(value));
  }

  function formatCount(value) {
    return String(Math.trunc(safeNumber(value)));
  }

  function addMetric(container, key, label, value) {
    const cell = document.createElement('div');
    cell.className = 'household-metric';
    const labelNode = document.createElement('span');
    labelNode.className = 'household-metric-label';
    labelNode.textContent = label;
    const valueNode = document.createElement('strong');
    valueNode.className = 'household-metric-value';
    valueNode.setAttribute('data-household-metric', key);
    valueNode.textContent = value;
    cell.appendChild(labelNode);
    cell.appendChild(valueNode);
    container.appendChild(cell);
  }

  function hideResults() {
    const results = el('householdResults');
    if (results) results.hidden = true;
  }

  function render(summary) {
    const metrics = el('householdMetrics');
    const breakdown = el('householdBreakdown');
    if (!metrics || !breakdown || !summary || typeof summary !== 'object') return;
    metrics.textContent = '';
    breakdown.textContent = '';
    MONEY_FIELDS.forEach(([key, label]) => {
      addMetric(metrics, key, label, formatMoney(summary[key]));
    });
    COUNT_FIELDS.forEach(([key, label]) => {
      addMetric(breakdown, key, label, formatCount(summary[key]));
    });
    const results = el('householdResults');
    if (results) results.hidden = false;
  }

  function clearState() {
    // Supersede any decrypt still in flight so a late response cannot repaint
    // a preview the user just cleared.
    previewSeq += 1;
    payloadA = null;
    payloadB = null;
    merged = null;
    ['householdFileA', 'householdFileB'].forEach((id) => {
      const input = el(id);
      if (input) input.value = '';
    });
    ['householdSecretA', 'householdSecretB'].forEach((id) => {
      const input = el(id);
      if (input) input.value = '';
    });
    const metrics = el('householdMetrics');
    if (metrics) metrics.textContent = '';
    const breakdown = el('householdBreakdown');
    if (breakdown) breakdown.textContent = '';
    hideResults();
    setText('householdError', '');
    setText('householdStatus', '');
    const button = el('householdPreviewBtn');
    if (button) button.disabled = false;
  }

  async function preview() {
    setText('householdError', '');
    setText('householdStatus', '');

    const fileA = el('householdFileA');
    const fileB = el('householdFileB');
    const secretA = el('householdSecretA');
    const secretB = el('householdSecretB');
    const button = el('householdPreviewBtn');
    if (!fileA || !fileB || !secretA || !secretB ||
        !fileA.files || !fileB.files || !fileA.files.length || !fileB.files.length) {
      setText('householdError', FILE_ERROR);
      return;
    }
    if (!secretA.value || !secretB.value) {
      setText('householdError', SECRET_ERROR);
      return;
    }

    const decode = window.DataProvider && window.DataProvider.decodeEncryptedBackup;
    const householdMerge = window.VMHouseholdMerge;
    if (typeof decode !== 'function' || !householdMerge ||
        typeof householdMerge.merge !== 'function') {
      setText('householdError', GENERIC_ERROR);
      return;
    }

    const seq = ++previewSeq;
    if (button) button.disabled = true;
    try {
      const jsonA = await fileA.files[0].text();
      const jsonB = await fileB.files[0].text();
      if (seq !== previewSeq) return;
      const decodedA = await decode.call(window.DataProvider, jsonA, secretA.value);
      const decodedB = await decode.call(window.DataProvider, jsonB, secretB.value);
      if (seq !== previewSeq) return;
      payloadA = decodedA;
      payloadB = decodedB;
      const result = householdMerge.merge(payloadA, payloadB, { now: new Date(), months: 6 });
      if (seq !== previewSeq) return;
      merged = result;
      render(result && result.summary);
      setText('householdStatus', READY_STATUS);
    } catch (failure) {
      if (seq === previewSeq) {
        payloadA = null;
        payloadB = null;
        merged = null;
        hideResults();
        setText('householdError', GENERIC_ERROR);
        setText('householdStatus', '');
      }
    } finally {
      if (seq === previewSeq && button) button.disabled = false;
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !el('householdSection')) return;
    const previewButton = el('householdPreviewBtn');
    if (previewButton) previewButton.addEventListener('click', preview);
    const clearButton = el('householdClearBtn');
    if (clearButton) clearButton.addEventListener('click', clearState);
  }

  init();
})();
