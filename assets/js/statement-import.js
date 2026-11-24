// statement-import.js — optional CSV statement import (Phase 1). All parsing client-side.
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  let currentParsed = null;
  let currentType = null;
  let currentFileText = null;

  function resetImport() {
    currentParsed = null;
    currentType = null;
    currentFileText = null;
    const preview = $('importPreview');
    if (preview) preview.innerHTML = '';
    const status = $('importStatusMsg');
    if (status) { status.textContent = ''; status.className = 'import-status'; }
    const fileInput = $('statementFile');
    if (fileInput) fileInput.value = '';
    const typeSel = $('statementType');
    if (typeSel) typeSel.value = 'bank-csv';
  }

  function showStatus(msg, isError) {
    const el = $('importStatusMsg');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'import-status' + (isError ? ' error' : (msg ? ' ok' : ''));
  }

  function openFor(section) {
    if (!window.VMModal) return;
    const form = $('importForm');
    if (!form) return;
    resetImport();
    const typeSel = $('statementType');
    if (typeSel) {
      if (section === 'loans') typeSel.value = 'home-loan-csv';
      else if (section === 'investments') typeSel.value = 'ppf-csv';
      else typeSel.value = 'bank-csv';
    }
    window.VMModal.open({
      title: 'Import statement (CSV)',
      element: form,
      focus: '#statementType',
      onClose: resetImport
    });
  }

  async function handleFileChange(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    showStatus('');
    if (file.size > 10 * 1024 * 1024) {
      showStatus('File too large (max 10 MB).', true);
      return;
    }
    const name = (file.name || '').toLowerCase();
    const isPdf = name.endsWith('.pdf');
    if (!name.endsWith('.csv') && !name.endsWith('.txt') && !isPdf) {
      showStatus('Unsupported file type. Use CSV, TXT, or text-based PDF.', true);
      return;
    }
    try {
      if (isPdf) {
        if (!window.VMStatementPdf) { showStatus('PDF support not loaded.', true); return; }
        showStatus('Reading PDF…', false);
        currentFileText = await window.VMStatementPdf.extractText(file);
      } else {
        currentFileText = await file.text();
      }
    } catch (err) {
      showStatus(err && err.message ? err.message : 'Could not read file.', true);
      currentParsed = null;
      renderPreview();
      return;
    }
    const det = window.VMStatementParsers.detectType(file.name, currentFileText);
    if (!det.ok) {
      showStatus(det.reason || 'Unrecognized format. Only standard layouts are supported.', true);
      currentParsed = null;
      renderPreview();
      return;
    }
    const typeSel = $('statementType');
    if (typeSel && det.type) typeSel.value = det.type;
    currentType = det.type;
    parseCurrent();
  }

  function parseCurrent() {
    if (!currentFileText || !window.VMStatementParsers) return;
    const typeSel = $('statementType');
    const t = (typeSel && typeSel.value) || currentType || 'bank-csv';
    currentType = t;
    let result = null;
    if (t === 'bank-csv') result = window.VMStatementParsers.parseBankCsv(currentFileText);
    else if (t === 'credit-card-csv') result = window.VMStatementParsers.parseCreditCardCsv(currentFileText);
    else if (t === 'home-loan-csv') result = window.VMStatementParsers.parseHomeLoanCsv(currentFileText);
    else if (t === 'ppf-csv') result = window.VMStatementParsers.parsePpfCsv(currentFileText);
    else if (t === 'epf-csv') result = window.VMStatementParsers.parseEpfCsv(currentFileText);
    else { showStatus('Unsupported type.', true); return; }
    if (!result || !result.ok) {
      showStatus((result && result.error) || 'Could not parse file.', true);
      currentParsed = null;
      renderPreview();
      return;
    }
    currentParsed = { type: t, result };
    showStatus(`Parsed ${t}. Review below, then click Save.`, false);
    renderPreview();
  }

  function renderPreview() {
    const el = $('importPreview');
    if (!el) return;
    if (!currentParsed) { el.innerHTML = '<p class="empty-state">No parsed data yet.</p>'; return; }
    const p = currentParsed;
    if (p.type === 'bank-csv' || p.type === 'credit-card-csv') {
      const rows = (p.result.rows || []).slice(0, 50);
      let html = '<div class="import-preview-wrap"><table class="import-preview-table"><caption class="sr-only">Parsed rows</caption><thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Description</th></tr></thead><tbody>';
      rows.forEach(r => {
        html += `<tr><td>${escapeHtml(r.date)}</td><td>${escapeHtml(r.type)}</td><td>${Number(r.amount||0).toFixed(2)}</td><td>${escapeHtml(r.note||'')}</td></tr>`;
      });
      html += '</tbody></table></div>';
      if ((p.result.rows || []).length > 50) html += `<p class="import-summary">Showing first 50 of ${p.result.rows.length} rows.</p>`;
      el.innerHTML = html;
    } else {
      const s = p.result.summary || {};
      el.innerHTML = `<div class="import-summary"><pre style="white-space:pre-wrap;font-size:12px">${escapeHtml(JSON.stringify(s, null, 2))}</pre></div>`;
    }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  async function commitImport() {
    if (!currentParsed) { showStatus('Nothing to import.', true); return; }
    if (!window.DataProvider || !window.DataProvider.getSession || !window.DataProvider.getSession()) {
      showStatus('You must be signed in to import.', true);
      return;
    }
    const btn = $('saveImportBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
    try {
      const p = currentParsed;
      if (p.type === 'bank-csv' || p.type === 'credit-card-csv') {
        // Need an account: use first account or prompt user to create one
        const accounts = await DataProvider.listAccounts();
        if (!accounts.length) {
          showStatus('Create at least one account first, then import.', true);
          return;
        }
        // For simplicity, use the first account; a full UI would let user pick
        const accountId = accounts[0].id;
        let imported = 0;
        for (const row of (p.result.rows || [])) {
          await DataProvider.saveTransaction({
            type: row.type,
            amount: row.amount,
            accountId,
            date: row.date,
            category: 'other',
            note: row.note || ''
          });
          // adjust balance manually
          const acc = accounts.find(a => a.id === accountId);
          if (acc) {
            const delta = row.type === 'income' ? row.amount : -row.amount;
            acc.balance = (acc.balance || 0) + delta;
            await DataProvider.saveAccount(acc);
          }
          imported++;
        }
        document.dispatchEvent(new Event('vm:transactions-changed'));
        showStatus(`Imported ${imported} transaction(s) into "${accounts[0].name}".`, false);
      } else if (p.type === 'home-loan-csv') {
        const s = p.result.summary || {};
        await DataProvider.saveLoan({
          name: 'Imported Home Loan',
          loanType: 'home',
          principal: s.outstanding || 0,
          annualRate: 0,
          monthsRemaining: 120,
          monthlyEmi: 0,
          startDate: new Date().toISOString().slice(0, 10)
        });
        document.dispatchEvent(new Event('vm:records-changed'));
        showStatus('Imported loan summary (please edit details).', false);
      } else if (p.type === 'ppf-csv' || p.type === 'epf-csv') {
        const s = p.result.summary || {};
        await DataProvider.saveHolding({
          name: p.type === 'ppf-csv' ? 'PPF (imported)' : 'EPF (imported)',
          type: p.type === 'ppf-csv' ? 'ppf' : 'epf',
          invested: s.invested || 0,
          currentValue: s.closing || s.invested || 0,
          note: 'Imported from statement'
        });
        document.dispatchEvent(new Event('vm:holdings-changed'));
        showStatus('Imported holding summary (please edit details).', false);
      }
      // Tell every dashboard module to reload from DataProvider so imported
      // rows are visible immediately, without a manual page refresh.
      document.dispatchEvent(new Event('vm:external-change'));
      currentParsed = null;
      renderPreview();
    } catch (err) {
      showStatus(err && err.message ? err.message : 'Import failed.', true);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Save import'; }
    }
  }

  function init() {
    const typeSel = $('statementType');
    const fileInput = $('statementFile');
    const saveBtn = $('saveImportBtn');
    const cancelBtn = $('cancelImportBtn');
    if (typeSel) typeSel.addEventListener('change', parseCurrent);
    if (fileInput) fileInput.addEventListener('change', handleFileChange);
    if (saveBtn) saveBtn.addEventListener('click', commitImport);
    if (cancelBtn) cancelBtn.addEventListener('click', () => { if (window.VMModal) window.VMModal.close(); });

    const ibA = $('importAccountsBtn');
    if (ibA) ibA.addEventListener('click', () => openFor('accounts'));
    const ibT = $('importTxBtn');
    if (ibT) ibT.addEventListener('click', () => openFor('transactions'));
    const ibL = $('importLoansBtn');
    if (ibL) ibL.addEventListener('click', () => openFor('loans'));
    const ibH = $('importHoldingsBtn');
    if (ibH) ibH.addEventListener('click', () => openFor('investments'));
  }

  window.VMStatementImport = { openFor, resetImport };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();