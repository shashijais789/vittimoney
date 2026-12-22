// dashboard-backup-check.js — decrypt-only backup readiness check view.
// An encrypted backup is decoded with DataProvider.decodeEncryptedBackup()
// (read-only, works while locked) and summarised by the pure VMBackupCheck
// module. Only allowlisted aggregate fields are rendered. This module never
// imports records, writes storage, makes a network call or logs anything.

(function () {
  'use strict';

  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const UNAVAILABLE = 'Backup check could not complete. Nothing was changed.';
  const READY_STATUS = 'Checked locally · no records imported.';
  const IDLE_STATUS = 'Choose an encrypted backup to check.';
  const MAX_FINDINGS = 12;
  // Findings count STORES, not records — keep the visible unit honest.
  const STORE_COUNT_KEYS = new Set(['missing-stores', 'empty-stores', 'dense-stores']);
  const STORE_KEYS = [
    'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns', 'sips',
    'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules', 'reports'
  ];
  const STORE_LABELS = {
    accounts: 'Accounts',
    transactions: 'Transactions',
    loans: 'Loans',
    goals: 'Goals',
    calculatorRuns: 'Calculator runs',
    sips: 'SIPs',
    budgets: 'Budgets',
    holdings: 'Holdings',
    documents: 'Documents',
    snapshots: 'Snapshots',
    categoryRules: 'Category rules',
    reports: 'Reports'
  };

  let checkSeq = 0;

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function setText(id, value) {
    const node = el(id);
    if (node) node.textContent = value;
  }

  function setHtml(id, value) {
    const node = el(id);
    if (node) node.innerHTML = value;
  }

  function focusNode(node) {
    if (node && typeof node.focus === 'function') node.focus({ preventScroll: true });
  }

  function safeInteger(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  }

  function isValidSummary(result) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return false;
    if (result.schemaVersion !== 2) return false;
    if (!Number.isSafeInteger(result.checked) || result.checked < 0) return false;
    if (!result.stores || typeof result.stores !== 'object' || Array.isArray(result.stores)) return false;
    if (typeof result.message !== 'string' || typeof result.truncated !== 'boolean') return false;
    if (!Array.isArray(result.findings)) return false;
    for (const key of STORE_KEYS) {
      if (!Number.isSafeInteger(result.stores[key]) || result.stores[key] < 0) return false;
    }
    for (const finding of result.findings) {
      if (!finding || typeof finding !== 'object' || Array.isArray(finding)) return false;
      if (typeof finding.key !== 'string' || typeof finding.reason !== 'string') return false;
      if (!Number.isSafeInteger(finding.count) || finding.count < 0) return false;
    }
    return true;
  }

  function findingsHtml(findings) {
    const shown = findings.slice(0, MAX_FINDINGS);
    if (!shown.length) return '<li class="empty-state">No review prompts in this backup.</li>';
    return shown.map((finding) => {
      const reason = escapeHtml(finding.reason);
      const count = safeInteger(finding.count);
      const singular = STORE_COUNT_KEYS.has(finding.key) ? 'store' : 'record';
      const noun = count === 1 ? singular : singular + 's';
      return '<li class="backup-check-finding">' +
        '<span class="backup-check-reason">' + reason + '</span>' +
        '<span class="backup-check-count">' + escapeHtml(count + ' ' + noun) + '</span>' +
        '</li>';
    }).join('');
  }

  function noteHtml(result) {
    const stores = STORE_KEYS.map((key) => (
      STORE_LABELS[key] + ': ' + safeInteger(result.stores[key])
    )).join(' · ');
    const checked = safeInteger(result.checked);
    let note = 'Schema ' + safeInteger(result.schemaVersion) +
      ' · Checked ' + checked + (checked === 1 ? ' record.' : ' records.') + ' ' + stores + '.';
    if (result.truncated === true) note += ' Showing the first ' + MAX_FINDINGS + ' findings.';
    note += ' ' + result.message;
    return escapeHtml(note);
  }

  function hideResults() {
    const results = el('backupCheckResults');
    if (results) results.hidden = true;
  }

  function render(result) {
    setHtml('backupCheckFindings', findingsHtml(result.findings));
    setHtml('backupCheckNote', noteHtml(result));
    const results = el('backupCheckResults');
    if (results) results.hidden = false;
  }

  function fail(seq) {
    if (seq !== checkSeq) return;
    hideResults();
    setHtml('backupCheckFindings', '');
    setHtml('backupCheckNote', '');
    setText('backupCheckStatus', '');
    setText('backupCheckError', UNAVAILABLE);
    focusNode(el('backupCheckSecret'));
  }

  function clearState() {
    const seq = ++checkSeq;
    hideResults();
    setHtml('backupCheckFindings', '');
    setHtml('backupCheckNote', '');
    setText('backupCheckStatus', IDLE_STATUS);
    setText('backupCheckError', '');
    const button = el('backupCheckBtn');
    if (button) button.disabled = false;
    const fileInput = el('backupCheckFile');
    if (fileInput) fileInput.value = '';
    const secretInput = el('backupCheckSecret');
    if (secretInput) secretInput.value = '';
    focusNode(fileInput);
    if (seq === checkSeq) document.dispatchEvent(new Event('vm:backup-check-refreshed'));
  }

  async function check() {
    const seq = ++checkSeq;
    const fileInput = el('backupCheckFile');
    const secretInput = el('backupCheckSecret');
    const button = el('backupCheckBtn');
    // The secret is read once and stays only in this call frame.
    const secret = secretInput && secretInput.value != null ? secretInput.value : '';

    hideResults();
    setHtml('backupCheckFindings', '');
    setHtml('backupCheckNote', '');
    setText('backupCheckStatus', '');
    setText('backupCheckError', '');
    if (button) button.disabled = true;

    try {
      if (!fileInput || !fileInput.files || !fileInput.files.length || !secret.trim()) {
        fail(seq);
        return;
      }
      const file = fileInput.files[0];
      if (typeof file.size === 'number' && file.size > MAX_FILE_BYTES) {
        fail(seq);
        return;
      }
      const decode = window.DataProvider && window.DataProvider.decodeEncryptedBackup;
      const summarize = window.VMBackupCheck && window.VMBackupCheck.summarize;
      if (typeof decode !== 'function' || typeof summarize !== 'function') {
        fail(seq);
        return;
      }

      const json = await file.text();
      if (seq !== checkSeq) return;
      const decoded = await decode.call(window.DataProvider, json, secret);
      if (seq !== checkSeq) return;
      const result = summarize.call(window.VMBackupCheck, decoded);
      if (seq !== checkSeq) return;
      if (!isValidSummary(result)) {
        fail(seq);
        return;
      }

      render(result);
      setText('backupCheckStatus', READY_STATUS);
      focusNode(el('backupCheckStatus'));
    } catch (failure) {
      fail(seq);
    } finally {
      if (seq === checkSeq) {
        if (button) button.disabled = false;
        if (fileInput) fileInput.value = '';
        if (secretInput) secretInput.value = '';
        document.dispatchEvent(new Event('vm:backup-check-refreshed'));
      }
    }
  }

  async function init() {
    let ready = false;
    try { ready = await window.AppReady; } catch (failure) { ready = false; }
    if (ready !== true || !el('backupCheckSection')) return;
    if (document.readyState === 'loading') {
      await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    }
    if (!el('backupCheckBtn') || !el('backupCheckFile') || !el('backupCheckSecret')) return;

    setText('backupCheckStatus', IDLE_STATUS);
    const button = el('backupCheckBtn');
    if (button) button.addEventListener('click', check);
    const clearButton = el('backupCheckClearBtn');
    if (clearButton) clearButton.addEventListener('click', clearState);
    document.addEventListener('vm:backup-check-reset', clearState);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
