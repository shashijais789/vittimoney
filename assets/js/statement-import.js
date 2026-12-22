// statement-import.js — optional, per-section statement import.
// Files are parsed locally, reviewed in an editable table, and only written
// after an explicit confirm. Every write goes through DataProvider batch APIs.
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const P = () => window.VMStatementParsers;

  const CATEGORIES = [
    ['food', 'Food & dining'], ['transport', 'Transport'], ['shopping', 'Shopping'],
    ['bills', 'Bills & utilities'], ['health', 'Health'], ['entertainment', 'Entertainment'],
    ['salary', 'Salary'], ['other', 'Other']
  ];
  const TYPE_LABELS = {
    'bank-csv': 'Bank account', 'credit-card-csv': 'Credit card',
    'home-loan-csv': 'Home loan', 'ppf-csv': 'PPF', 'epf-csv': 'EPF'
  };

  let parsed = null;
  let currentFileText = null;
  let currentFileHash = '';
  let currentDetection = null;
  let currentFileIsPdf = false;
  let importScope = 'transactions'; // accounts | transactions | loans | investments
  let lastBatch = null; // only a batch saved during this open page session
  let undoArmed = false;
  let rules = []; // decrypted saved rules, kept in memory for this page session only
  let rulePlan = null; // uncommitted category suggestions awaiting review
  let accounts = [];
  let existingTransactions = [];
  let existingLoans = [];
  let existingHoldings = [];
  let batches = [];

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function nowMonth() {
    return new Date().toISOString().slice(0, 7);
  }

  function showStatus(message, isError) {
    const el = $('importStatusMsg');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'import-status' + (isError ? ' error' : (message ? ' ok' : ''));
    // Errors are announced as alerts and take focus so keyboard and screen
    // reader users see them beside the file input, not below the preview.
    el.setAttribute('role', isError && message ? 'alert' : 'status');
    if (isError && message) el.focus();
  }

  function getLocale() {
    const el = $('statementLocale');
    return el && el.value && el.value !== 'auto' ? el.value : 'auto';
  }

  function isAccountsScope() { return importScope === 'accounts'; }

  function isRowImport() {
    return parsed && (parsed.type === 'bank-csv' || parsed.type === 'credit-card-csv');
  }

  function setRuleUndoVisible(visible) {
    const button = $('undoRulesBtn');
    if (!button) return;
    button.hidden = !visible;
    button.disabled = !visible;
  }

  function clearRulePlan() {
    rulePlan = null;
    setRuleUndoVisible(false);
  }

  // The balance checkbox lives inside the preview that gets rebuilt on every
  // render, so its state must be dropped whenever parsed data is replaced.
  function clearBalanceFlag() {
    if (parsed) parsed.updateBalance = false;
  }

  function humanCategoryLabel(value) {
    return String(value).split(/[-_]/).map((part) => (
      part ? part.charAt(0).toUpperCase() + part.slice(1) : ''
    )).join(' ');
  }

  // The preview select must be able to show any category a saved rule can
  // suggest, including categories owned by the rules engine.
  function categoryDefinitions() {
    const engine = window.VMCategoryRules;
    const engineCategories = engine && Array.isArray(engine.CATEGORIES)
      ? engine.CATEGORIES.map((entry) => (
        Array.isArray(entry) ? entry : (entry && entry.key ? [entry.key, entry.label] : null)
      )).filter(Boolean)
      : [];
    const rowCategories = parsed && Array.isArray(parsed.rows)
      ? parsed.rows.map((row) => [row.category, row.category]) : [];
    const seen = new Set();
    return CATEGORIES.concat(engineCategories, rowCategories).filter((entry) => {
      if (!Array.isArray(entry) || !entry[0] || seen.has(entry[0])) return false;
      seen.add(entry[0]);
      return true;
    }).map(([value, label]) => [value, label || humanCategoryLabel(value)]);
  }

  function defaultTypeForScope() {
    if (importScope === 'loans') return 'home-loan-csv';
    if (importScope === 'investments') return 'ppf-csv';
    return 'bank-csv';
  }

  function allowedTypesForScope() {
    if (importScope === 'loans') return ['home-loan-csv'];
    if (importScope === 'investments') return ['ppf-csv', 'epf-csv'];
    return ['bank-csv', 'credit-card-csv'];
  }

  function scopeName() {
    if (importScope === 'accounts') return 'Accounts';
    if (importScope === 'loans') return 'Loans';
    if (importScope === 'investments') return 'Investments';
    return 'Transactions';
  }

  function closingBalanceFor(type, value) {
    const raw = Number(value) || 0;
    return type === 'credit-card-csv' ? -Math.abs(raw) : raw;
  }

  function resetImport() {
    hideMapping();
    clearBalanceFlag();
    parsed = null;
    undoArmed = false;
    clearRulePlan();
    currentFileText = null;
    currentFileHash = '';
    currentDetection = null;
    currentFileIsPdf = false;
    const preview = $('importPreview');
    if (preview) preview.innerHTML = '<p class="empty-state">No parsed data yet.</p>';
    const status = $('importStatusMsg');
    if (status) { status.textContent = ''; status.className = 'import-status'; status.setAttribute('role', 'status'); }
    const fileInput = $('statementFile');
    if (fileInput) fileInput.value = '';
    const typeSel = $('statementType');
    if (typeSel) { typeSel.value = defaultTypeForScope(); typeSel.disabled = false; }
    const localeSel = $('statementLocale');
    if (localeSel) localeSel.value = 'auto';
    ['importSummary', 'importWarnings', 'importDuplicateWarning'].forEach((id) => {
      const el = $(id);
      if (el) { el.hidden = true; el.textContent = ''; }
    });
    updateSaveButton();
  }

  function updateSaveButton() {
    const button = $('saveImportBtn');
    if (!button) return;
    const count = parsed
      ? (isAccountsScope()
        ? (parsed.accountImport && parsed.accountImport.include ? 1 : 0)
        : parsed.rows.filter((row) => row.include).length)
      : 0;
    const noun = isAccountsScope() ? 'account' : 'row';
    button.textContent = 'Save ' + count + ' reviewed ' + noun + (count === 1 ? '' : 's');
    const applyBtn = $('applyRulesBtn');
    if (applyBtn) applyBtn.disabled = !parsed || !Array.isArray(parsed.rows) || !parsed.rows.length;
  }

  async function captureImport(parseStatus, count, meta) {
    if (!window.Analytics || !window.Analytics.capture) return;
    const info = meta || {};
    const payload = {
      periodMonth: (parsed && parsed.periodMonth) || info.periodMonth || nowMonth(),
      sourceKind: (parsed && parsed.sourceKind) || info.sourceKind || 'unknown',
      rowCountBand: P().rowCountBand(count),
      parseStatus
    };
    try { await window.Analytics.capture('import_event', payload); } catch (e) { /* local analytics must never block an import */ }
  }

  async function loadRelated() {
    if (!window.DataProvider || !window.DataProvider.getSession || !window.DataProvider.getSession()) return;
    let loadedRules;
    [accounts, existingTransactions, existingLoans, existingHoldings, batches, loadedRules] = await Promise.all([
      DataProvider.listAccounts(),
      DataProvider.listTransactions(),
      DataProvider.listLoans(),
      DataProvider.listHoldings(),
      DataProvider.listImportBatches({ status: 'approved' }),
      DataProvider.listCategoryRules()
    ]);
    // Rules are decrypted by the provider; only patterns and categories are
    // kept in memory. Never log or forward them to analytics.
    rules = Array.isArray(loadedRules) ? loadedRules : [];
    // Undo is deliberately page-session scoped: loading the modal must not
    // offer to roll back an unrelated import from a previous visit.
    refreshUndoButton();
    if (parsed && !parsed.statementAccountId && accounts.length) parsed.statementAccountId = accounts[0].id;
    if (parsed && !parsed.balanceAccountId && accounts.length) parsed.balanceAccountId = accounts[0].id;
  }

  function refreshUndoButton() {
    const button = $('undoImportBtn');
    if (!button) return;
    button.hidden = !lastBatch;
    button.disabled = !lastBatch;
    button.textContent = undoArmed ? 'Confirm undo' : 'Undo last import';
    if (lastBatch) {
      const label = (undoArmed ? 'Confirm undo: ' : 'Undo last import: ') + batchDetails(lastBatch);
      button.title = label;
      button.setAttribute('aria-label', label);
    } else {
      button.removeAttribute('title');
      button.removeAttribute('aria-label');
    }
  }

  function batchDetails(batch) {
    if (!batch) return '';
    const count = Array.isArray(batch.rows) ? batch.rows.length : 0;
    return (TYPE_LABELS[batch.statementType] || batch.statementType || 'statement') +
      ' · ' + count + ' reviewed row' + (count === 1 ? '' : 's') +
      (batch.periodMonth ? ' · ' + batch.periodMonth : '');
  }

  function openFor(section) {
    if (!window.VMModal || !$('importForm')) return;
    importScope = ['accounts', 'loans', 'investments'].includes(section) ? section : 'transactions';
    resetImport();
    const typeSel = $('statementType');
    if (typeSel) typeSel.value = defaultTypeForScope();
    window.VMModal.open({
      title: 'Import statement — ' + scopeName(),
      element: $('importForm'),
      focus: '#statementType',
      onClose: resetImport
    });
    loadRelated().catch(() => {});
  }

  function parseByType(type, text, detection) {
    const opts = Object.assign({}, detection || {}, {
      headerIndex: detection && detection.headerIndex,
      filenameHint: Boolean(detection && detection.filenameHint),
      locale: getLocale()
    });
    if (type === 'bank-csv') return P().parseBankCsv(text, opts);
    if (type === 'credit-card-csv') return P().parseCreditCardCsv(text, opts);
    if (type === 'home-loan-csv') return P().parseHomeLoanCsv(text, opts);
    if (type === 'ppf-csv') return P().parsePpfCsv(text, opts);
    if (type === 'epf-csv') return P().parseEpfCsv(text, opts);
    return { ok: false, error: 'Unsupported statement type.' };
  }

  async function rejectFile(message, count, meta) {
    showStatus(message, true);
    clearBalanceFlag();
    parsed = null;
    clearRulePlan();
    currentFileText = null;
    currentFileHash = '';
    currentDetection = null;
    currentFileIsPdf = false;
    const fileInput = $('statementFile');
    if (fileInput) fileInput.value = '';
    const typeSel = $('statementType');
    if (typeSel) { typeSel.value = defaultTypeForScope(); typeSel.disabled = false; }
    renderPreview();
    await captureImport('failed', count || 0, meta);
  }

  // A locale change after a successful parse must not force a re-upload, but
  // it must also never leave stale parsed rows on screen.
  async function failReparse(message, meta) {
    showStatus(message, true);
    clearBalanceFlag();
    parsed = null;
    clearRulePlan();
    renderPreview();
    await captureImport('failed', 0, meta);
  }

  function prepareParsed() {
    if (!currentDetection || !currentFileText) return 'Choose a statement file first.';
    const type = currentDetection.type;
    const raw = parseByType(type, currentFileText, currentDetection);
    if (!raw || !raw.ok) return (raw && raw.error) || 'Could not parse file.';
    const normalised = P().normalise(type, raw, currentFileText, {
      fileHash: currentFileHash,
      accountId: accounts[0] && accounts[0].id,
      filenameHint: Boolean(currentDetection.filenameHint)
    });
    const checked = P().validateBatch(currentFileText, normalised, { locale: getLocale() });
    if (!checked || !checked.ok) return (checked && checked.error) || 'Statement failed validation.';
    parsed = checked;
    // A fresh parse (or reparse) invalidates prior suggestions and balance
    // choices. Rules are only ever applied by the explicit Apply button.
    clearBalanceFlag();
    clearRulePlan();
    parsed.fileKind = currentFileIsPdf ? 'pdf' : 'csv';
    parsed.statementKey = statementKey(parsed.type, parsed.summary,
      isAccountsScope() ? currentFileHash.slice(0, 16) : '');
    if (parsed.parseErrors > 0) {
      const noun = parsed.parseErrors === 1 ? 'row' : 'rows';
      const verb = parsed.parseErrors === 1 ? 'was' : 'were';
      parsed.warnings.unshift(parsed.parseErrors + ' ' + noun +
        ' could not be parsed and ' + verb + ' skipped. Check the source file before saving.');
    }
    if (isAccountsScope()) {
      const s = parsed.summary || {};
      const label = parsed.type === 'credit-card-csv' ? 'Card' : 'Bank';
      parsed.accountImport = {
        include: true,
        name: P().redact(String(s.institution || label) + (s.maskedId ? ' ' + s.maskedId : ' (imported)')),
        type: parsed.type === 'credit-card-csv' ? 'credit' : 'bank',
        balance: closingBalanceFor(parsed.type, s.closingBalance)
      };
    }
    findDuplicates();
    renderPreview();
    showStatus('Parsed ' + parsed.type + '. Review, edit, then click Save.', false);
    captureImport('parsed', parsed.rows.length).catch(() => {});
    return null;
  }

  async function onLocaleChange() {
    if (!currentFileText || !currentDetection) return;
    const ambiguous = P().findAmbiguousDates(currentFileText, { locale: getLocale() });
    if (ambiguous.length) {
      await failReparse('Ambiguous date ' + ambiguous[0] + '. Choose a date format or use YYYY-MM-DD.',
        { sourceKind: currentDetection.sourceKind });
      return;
    }
    const error = prepareParsed();
    if (error) await failReparse(error, { sourceKind: currentDetection.sourceKind });
  }

  // ---- Column mapping for layouts detection does not recognise ----------
  let mapping = null; // { text, name } while the mapping panel is open

  function hideMapping() {
    mapping = null;
    const panel = $('importMapping');
    if (panel) panel.hidden = true;
    const err = $('importMappingError');
    if (err) err.textContent = '';
  }

  function columnOptions(headers, selected) {
    const none = '<option value="-1">— none —</option>';
    return none + headers.map((h, i) => {
      const label = 'Column ' + (i + 1) + (String(h || '').trim() ? ': ' + P().redact(String(h)).slice(0, 40) : '');
      return '<option value="' + i + '"' + (i === selected ? ' selected' : '') + '>' + escapeHtml(label) + '</option>';
    }).join('');
  }

  function fillColumnSelects(rows, headerIndex, guesses) {
    const headers = rows[headerIndex] || [];
    document.querySelectorAll('#importMapping select[data-map]').forEach((sel) => {
      const key = sel.getAttribute('data-map');
      const guess = guesses && Number.isInteger(guesses[key]) ? guesses[key] : -1;
      sel.innerHTML = columnOptions(headers, guess);
    });
  }

  function showMapping(text, name) {
    const rows = P().parseCsv(text);
    const suggestion = P().suggestMapping(text);
    mapping = { text, name, rows };
    const rowSel = $('mapHeaderRow');
    rowSel.innerHTML = rows.slice(0, 30).map((row, i) => {
      const preview = P().redact(row.filter((v) => String(v || '').trim()).join(' · ')).slice(0, 60);
      return '<option value="' + i + '"' + (i === suggestion.headerIndex ? ' selected' : '') + '>'
        + escapeHtml('Row ' + (i + 1) + ': ' + preview) + '</option>';
    }).join('');
    fillColumnSelects(rows, suggestion.headerIndex, suggestion.columns);
    $('importMappingError').textContent = '';
    $('importMapping').hidden = false;
  }

  async function applyMapping() {
    if (!mapping) return;
    const err = $('importMappingError');
    err.textContent = '';
    const columns = {};
    document.querySelectorAll('#importMapping select[data-map]').forEach((sel) => {
      columns[sel.getAttribute('data-map')] = Number(sel.value);
    });
    if (columns.date < 0 || columns.desc < 0) { err.textContent = 'Choose the Date and Description columns.'; return; }
    if (columns.debit < 0 && columns.credit < 0 && columns.amount < 0) {
      err.textContent = 'Choose Money out / Money in, or a single amount column.';
      return;
    }
    const detection = {
      ok: true, type: 'bank-csv', sourceKind: 'bank-csv',
      headerIndex: Number($('mapHeaderRow').value) || 0,
      columns, mapped: true,
      filenameHint: /(bank|statement)/i.test(String(mapping.name || ''))
    };
    try {
      currentFileHash = await P().sha256(mapping.text);
    } catch (e) {
      err.textContent = 'Secure context is required for import.';
      return;
    }
    currentDetection = detection;
    currentFileText = mapping.text;
    currentFileIsPdf = false;
    await loadRelated();
    const error = prepareParsed();
    if (error) {
      parsed = null;
      renderPreview();
      err.textContent = error;
      return;
    }
    const typeSel = $('statementType');
    if (typeSel) { typeSel.value = 'bank-csv'; typeSel.disabled = true; }
    hideMapping();
  }

  async function handleFileChange(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    hideMapping();
    showStatus('');
    clearBalanceFlag();
    parsed = null;
    clearRulePlan();
    currentFileText = null;
    currentFileHash = '';
    currentDetection = null;
    currentFileIsPdf = false;
    renderPreview();
    const name = (file.name || '').toLowerCase();
    const isPdf = name.endsWith('.pdf');
    if (file.size > P().LIMITS.maxBytes) {
      await rejectFile('File too large (max 10 MB).', 0, { sourceKind: isPdf ? 'bank-pdf' : 'bank-csv' });
      return;
    }
    if (!name.endsWith('.csv') && !name.endsWith('.txt') && !isPdf) {
      await rejectFile('Unsupported file type. Use CSV, TXT, or text-based PDF.', 0);
      return;
    }
    let text;
    try {
      if (isPdf) {
        if (!window.VMStatementPdf) throw new Error('PDF support not loaded.');
        showStatus('Reading PDF…', false);
        text = await window.VMStatementPdf.extractText(file);
      } else {
        text = await file.text();
      }
    } catch (error) {
      await rejectFile(error && error.message ? error.message : 'Could not read file.', 0, { sourceKind: isPdf ? 'bank-pdf' : 'bank-csv' });
      return;
    }

    const ambiguous = P().findAmbiguousDates(text, { locale: getLocale() });
    if (ambiguous.length) {
      await rejectFile('Ambiguous date ' + ambiguous[0] + '. Choose a date format in step 2 or use YYYY-MM-DD.', 0, { sourceKind: isPdf ? 'bank-pdf' : 'bank-csv' });
      return;
    }

    const detection = P().detectType(file.name, text);
    if (!detection.ok && !isPdf && allowedTypesForScope().includes('bank-csv') && P().parseCsv(text).length > 1) {
      // Not a layout we know: offer to match the columns instead of failing.
      await rejectFile('This layout was not recognised. Match its columns below, or choose a different file.', 0, { sourceKind: 'unknown' });
      showMapping(text, file.name);
      return;
    }
    if (!detection.ok) {
      await rejectFile(detection.reason || 'Unrecognized statement layout.', 0, { sourceKind: isPdf ? 'bank-pdf' : 'unknown' });
      return;
    }
    if (!allowedTypesForScope().includes(detection.type)) {
      await rejectFile('This is a ' + (TYPE_LABELS[detection.type] || detection.type) +
        ' statement. Use the ' + scopeName() + ' Import button for it.', 0, { sourceKind: detection.sourceKind });
      return;
    }
    currentDetection = detection;
    currentFileText = text;
    currentFileIsPdf = isPdf;
    const typeSel = $('statementType');
    if (typeSel) { typeSel.value = detection.type; typeSel.disabled = true; }

    try {
      currentFileHash = await P().sha256(text);
    } catch (error) {
      await rejectFile('Secure context is required for import.', 0, { sourceKind: detection.sourceKind });
      return;
    }
    await loadRelated();
    const error = prepareParsed();
    if (error) await rejectFile(error, 0, { sourceKind: detection.sourceKind });
  }

  function statementKey(type, summary, differentiator) {
    const s = summary || {};
    const id = s.maskedId || '';
    if (type === 'bank-csv' || type === 'credit-card-csv') {
      const prefix = type === 'credit-card-csv' ? 'card:' : 'bank:';
      const label = String(s.institution || (type === 'credit-card-csv' ? 'Card' : 'Bank'));
      // A masked ID is the natural account identity. Without one, fall back to
      // a stable file differentiator so two same-bank statements do not upsert
      // into a single account, while re-importing one file still updates it.
      return prefix + label + ':' + (id || differentiator || '');
    }
    if (type === 'home-loan-csv') return 'loan:' + String(s.lender || 'Home loan') + ':' + id;
    if (type === 'ppf-csv') return 'ppf:' + (id || 'PPF');
    if (type === 'epf-csv') return 'epf:' + (id || 'EPF');
    return 'unknown';
  }

  function findDuplicates(preserveIncludes) {
    if (!parsed) return;
    const previous = parsed.rows.map((row) => row.include);
    const fileDuplicate = batches.some((batch) => (
      batch.fileHash && batch.fileHash === parsed.fileHash &&
      batch.statementType === parsed.type &&
      batch.periodMonth === parsed.periodMonth
    ));
    parsed.fileDuplicate = fileDuplicate;
    const transactionKeys = new Set();
    for (const txn of existingTransactions) {
      transactionKeys.add(P().fingerprint(txn));
      // Generated fingerprints are stored as statementKey without redaction;
      // matching on them keeps duplicates detectable across different files.
      if (txn.statementKey) transactionKeys.add(txn.statementKey);
    }
    const summaryDuplicate = existingLoans.concat(existingHoldings)
      .some((record) => record.statementKey === parsed.statementKey);
    parsed.rows.forEach((row, index) => {
      if (parsed.type === 'bank-csv' || parsed.type === 'credit-card-csv') {
        const accountId = row.accountId || parsed.statementAccountId || '';
        const fingerprint = P().fingerprint({
          accountId, date: row.date, amount: row.amount, reference: row.reference || ''
        });
        const key = row.reference || P().fingerprint({ accountId, date: row.date, amount: row.amount });
        row.duplicate = transactionKeys.has(key) || transactionKeys.has(fingerprint);
      } else {
        row.duplicate = summaryDuplicate;
      }
      row.status = fileDuplicate ? 'Already imported' : (row.duplicate ? 'Duplicate' : 'New');
      // New files default duplicates off. After a manual edit, keep the
      // user's include choice even if the edit makes the row look duplicated.
      row.include = preserveIncludes ? previous[index] : !(row.duplicate || fileDuplicate);
    });
  }

  function refreshRowStatus(index) {
    const row = parsed && parsed.rows[index];
    const preview = $('importPreview');
    const tr = preview && preview.querySelector('tr.import-row[data-row="' + index + '"]');
    if (!row || !tr) return;
    tr.classList.toggle('row-duplicate', Boolean(row.duplicate));
    tr.classList.toggle('row-review', parsed.confidence < 85);
    const status = tr.querySelector('.row-status');
    if (status) status.textContent = row.include && row.duplicate ? 'Included duplicate' : row.status;
  }

  function accountOptions(selected) {
    if (!accounts.length) return '<option value="">Create an account first</option>';
    return accounts.map((account) => (
      '<option value="' + escapeHtml(account.id) + '"' + (account.id === selected ? ' selected' : '') + '>' +
      escapeHtml(account.name) + '</option>'
    )).join('');
  }

  function categoryOptions(selected) {
    const options = categoryDefinitions();
    if (selected && !options.some(([value]) => value === selected)) {
      options.push([selected, humanCategoryLabel(selected)]);
    }
    return options.map(([value, label]) => (
      '<option value="' + escapeHtml(value) + '"' + (value === selected ? ' selected' : '') + '>' +
      escapeHtml(label) + '</option>'
    )).join('');
  }

  function typeOptions(selected) {
    return [['expense', 'Expense'], ['income', 'Income']].map(([value, label]) => (
      '<option value="' + value + '"' + (value === selected ? ' selected' : '') + '>' + label + '</option>'
    )).join('');
  }

  function money(value) {
    const n = Math.abs(Number(value) || 0);
    if (window.VittiCurrency) return window.VittiCurrency.formatINR(n);
    return '₹' + n.toFixed(2);
  }

  function renderSummary() {
    const el = $('importSummary');
    if (!el) return;
    if (!parsed) { el.hidden = true; return; }
    const s = parsed.summary || {};
    const parts = [
      '<strong>' + escapeHtml(TYPE_LABELS[parsed.type] || parsed.type) + '</strong>',
      parsed.fileKind === 'pdf' ? 'Text PDF' : 'CSV',
      'Confidence ' + parsed.confidence + '%',
      parsed.periodMonth ? 'Period ' + escapeHtml(parsed.periodMonth) : ''
    ].filter(Boolean);
    if (s.institution || s.lender) parts.push(escapeHtml(s.institution || s.lender));
    if (s.maskedId) parts.push('ID ' + escapeHtml(s.maskedId));
    let html = '<p>' + parts.join(' · ') + '</p>';
    if (!isAccountsScope() && isRowImport()) {
      html += '<div class="import-balance-row">' +
        '<label for="importBalanceAccount">Statement account</label>' +
        '<select id="importBalanceAccount">' + accountOptions(parsed.balanceAccountId) + '</select>' +
        '<label for="importClosingBalance">Closing balance (₹)</label>' +
        '<input type="number" step="0.01" id="importClosingBalance" value="' +
        escapeHtml(closingBalanceFor(parsed.type, s.closingBalance)) + '">' +
        '<label class="import-check"><input type="checkbox" id="importUpdateBalance"' +
        (parsed.updateBalance ? ' checked' : '') + '>' +
        ' Apply this closing balance on save</label>' +
        '<p class="import-summary" id="importBalanceHelp">Statement rows never change balances. This applies only when checked.</p>' +
        '</div>';
    }
    el.innerHTML = html;
    el.hidden = false;
  }

  function renderWarnings() {
    const warnings = $('importWarnings');
    const duplicate = $('importDuplicateWarning');
    if (warnings) {
      const text = parsed && parsed.warnings.length ? parsed.warnings.join(' ') : '';
      warnings.hidden = !text;
      warnings.textContent = text;
      if (text) warnings.setAttribute('role', 'status');
      else warnings.removeAttribute('role');
    }
    if (duplicate) {
      const text = parsed && parsed.fileDuplicate
        ? 'You already imported this statement. Matching rows are unchecked; tick them to force a new import.'
        : (parsed && parsed.rows.some((r) => r.duplicate)
          ? 'Some rows match records already in this profile. They are unchecked by default.'
          : '');
      duplicate.hidden = !text;
      duplicate.textContent = text;
    }
  }

  function summaryField(label, key, value, type) {
    return '<tr><th scope="row">' + escapeHtml(label) + '</th><td data-label="' + escapeHtml(label) + '">' +
      '<input class="import-summary-field" data-key="' + escapeHtml(key) + '" type="' + (type || 'number') +
      '" step="0.01" value="' + escapeHtml(value == null ? '' : value) + '" aria-label="' + escapeHtml(label) + '"></td></tr>';
  }

  function renderTransactionTable() {
    const rows = parsed.rows;
    let html = '<div class="import-preview-wrap"><table class="import-preview-table">' +
      '<caption>Review ' + rows.length + ' parsed row' + (rows.length === 1 ? '' : 's') + '. Uncheck any row to exclude it.</caption>' +
      '<thead><tr><th scope="col">Include</th><th scope="col">Date</th><th scope="col">Description</th>' +
      '<th scope="col">Type</th><th scope="col">Amount</th><th scope="col">Target account</th>' +
      '<th scope="col">Category</th><th scope="col">Status</th></tr></thead><tbody>';
    rows.forEach((row, index) => {
      const classes = ['import-row'];
      if (row.duplicate) classes.push('row-duplicate');
      if (parsed.confidence < 85) classes.push('row-review');
      html += '<tr class="' + classes.join(' ') + '" data-row="' + index + '">' +
        '<td data-label="Include"><input type="checkbox" class="import-row-include" data-row="' + index + '"' + (row.include ? ' checked' : '') +
        ' aria-label="Include row ' + (index + 1) + '"></td>' +
        '<td data-label="Date"><input type="date" class="import-row-date" data-row="' + index + '" value="' + escapeHtml(row.date) +
        '" aria-label="Date for row ' + (index + 1) + '"></td>' +
        '<td class="import-note" data-label="Description">' + escapeHtml(row.note || '') + '</td>' +
        '<td data-label="Type"><select class="import-row-type" data-row="' + index + '" aria-label="Type for row ' + (index + 1) + '">' + typeOptions(row.type) + '</select></td>' +
        '<td data-label="Amount"><input type="number" min="0" step="0.01" class="import-row-amount" data-row="' + index + '" value="' + escapeHtml(row.amount) +
        '" aria-label="Amount for row ' + (index + 1) + '"></td>' +
        '<td data-label="Target account"><select class="import-row-account" data-row="' + index + '" aria-label="Target account for row ' + (index + 1) + '">' + accountOptions(row.accountId || parsed.statementAccountId) + '</select></td>' +
        '<td data-label="Category"><select class="import-row-category" data-row="' + index + '" aria-label="Category for row ' + (index + 1) + '">' + categoryOptions(row.category) + '</select></td>' +
        '<td data-label="Status"><span class="row-status">' + escapeHtml(row.include && row.duplicate ? 'Included duplicate' : row.status) + '</span></td>' +
        '</tr>';
    });
    html += '</tbody></table></div>';
    return html;
  }

  function accountTypeOptions(selected) {
    return [['bank', 'Bank'], ['credit', 'Credit card'], ['cash', 'Cash'], ['investment', 'Investment']]
      .map(([value, label]) => (
        '<option value="' + value + '"' + (value === selected ? ' selected' : '') + '>' + label + '</option>'
      )).join('');
  }

  function renderAccountTable() {
    const account = parsed.accountImport || { include: true, name: 'Imported account', type: 'bank', balance: 0 };
    return '<div class="import-preview-wrap"><table class="import-preview-table">' +
      '<caption>Review the account details. Nothing is saved until you click Save.</caption>' +
      '<thead><tr><th scope="col">Field</th><th scope="col">Value</th></tr></thead><tbody>' +
      '<tr><th scope="row">Include</th><td><input type="checkbox" id="importAccountInclude" aria-label="Include this account"' +
      (account.include ? ' checked' : '') + '></td></tr>' +
      '<tr><th scope="row">Account name</th><td><input type="text" id="importAccountName" value="' +
      escapeHtml(account.name) + '" aria-label="Account name"></td></tr>' +
      '<tr><th scope="row">Account type</th><td><select id="importAccountType" aria-label="Account type">' +
      accountTypeOptions(account.type) + '</select></td></tr>' +
      '<tr><th scope="row">Opening balance</th><td><input type="number" step="0.01" id="importAccountBalance" value="' +
      escapeHtml(account.balance) + '" aria-label="Opening balance"></td></tr>' +
      '<tr><th scope="row">Status</th><td><span class="row-status">Ready to review</span></td></tr>' +
      '</tbody></table></div>';
  }

  function renderSummaryTable() {
    const row = parsed.rows[0];
    const summary = row.summary || {};
    let fields = '';
    if (parsed.type === 'home-loan-csv') {
      fields = summaryField('Lender / record name', 'name', summary.name || (summary.lender || 'Home loan') + ' Home Loan', 'text') +
        summaryField('Outstanding principal', 'outstanding', summary.outstanding) +
        summaryField('Annual rate %', 'annualRate', summary.annualRate) +
        summaryField('Months remaining', 'monthsRemaining', summary.monthsRemaining) +
        summaryField('Monthly EMI', 'monthlyEmi', summary.monthlyEmi);
    } else {
      const label = parsed.type === 'ppf-csv' ? 'PPF' : 'EPF';
      fields = summaryField('Record name', 'name', summary.name || (label + (summary.maskedId ? ' ' + summary.maskedId : ' (imported)')), 'text') +
        summaryField('Invested', 'invested', summary.invested) +
        summaryField('Current value', 'closing', summary.closing);
    }
    return '<div class="import-preview-wrap"><table class="import-preview-table">' +
      '<caption>Review the extracted summary. Every value can be edited before saving.</caption>' +
      '<thead><tr><th scope="col">Field</th><th scope="col">Value</th></tr></thead><tbody>' +
      '<tr><th scope="row">Include</th><td data-label="Include"><input type="checkbox" id="importSummaryInclude" aria-label="Include this summary"' +
      (row.include ? ' checked' : '') + '></td></tr>' + fields +
      '<tr><th scope="row">Status</th><td data-label="Status"><span class="row-status">' + escapeHtml(row.status) + '</span></td></tr>' +
      '</tbody></table></div>';
  }

  function renderPreview() {
    const el = $('importPreview');
    if (!el) return;
    renderSummary();
    renderWarnings();
    if (!parsed) {
      el.innerHTML = '<p class="empty-state">No parsed data yet.</p>';
      updateSaveButton();
      return;
    }
    if (isAccountsScope()) el.innerHTML = renderAccountTable();
    else if (isRowImport()) el.innerHTML = renderTransactionTable();
    else el.innerHTML = renderSummaryTable();
    updateSaveButton();
  }

  function applyFormChange(event) {
    if (!parsed) return;
    const target = event.target;
    if (target === $('statementLocale')) return; // handled by onLocaleChange
    const dataKey = target.getAttribute && target.getAttribute('data-key');
    if (dataKey && target.classList.contains('import-summary-field')) {
      const summary = parsed.rows[0].summary;
      summary[dataKey] = dataKey === 'name' ? P().redact(target.value) : Number(target.value);
      return;
    }
    if (target.id === 'importSummaryInclude') {
      parsed.rows[0].include = target.checked;
      updateSaveButton();
      return;
    }
    if (target.id === 'importAccountInclude') {
      parsed.accountImport.include = target.checked;
      updateSaveButton();
      return;
    }
    if (target.id === 'importAccountName') {
      parsed.accountImport.name = P().redact(target.value);
      return;
    }
    if (target.id === 'importAccountType') {
      parsed.accountImport.type = target.value;
      return;
    }
    if (target.id === 'importAccountBalance') {
      parsed.accountImport.balance = Number(target.value);
      return;
    }
    if (target.id === 'importUpdateBalance') {
      parsed.updateBalance = target.checked;
      return;
    }
    if (target.id === 'importBalanceAccount') {
      parsed.balanceAccountId = target.value;
      return;
    }
    if (target.id === 'importClosingBalance') {
      if (!parsed.summary) parsed.summary = {};
      parsed.summary.closingBalance = Number(target.value);
      return;
    }
    const index = Number(target.getAttribute && target.getAttribute('data-row'));
    if (!Number.isInteger(index) || !parsed.rows[index]) return;
    const row = parsed.rows[index];
    if (target.classList.contains('import-row-include')) row.include = target.checked;
    else if (target.classList.contains('import-row-date')) row.date = target.value;
    else if (target.classList.contains('import-row-type')) row.type = target.value;
    else if (target.classList.contains('import-row-amount')) row.amount = Math.abs(Number(target.value) || 0);
    else if (target.classList.contains('import-row-account')) row.accountId = target.value;
    else if (target.classList.contains('import-row-category')) row.category = target.value;
    else return;
    findDuplicates(true);
    refreshRowStatus(index);
    renderWarnings();
    updateSaveButton();
  }

  function rulePlanChangeCount(plan) {
    if (!plan) return 0;
    if (Array.isArray(plan.changes)) return plan.changes.length;
    if (Array.isArray(plan.suggestions)) return plan.suggestions.length;
    const value = plan.applied != null ? plan.applied
      : (plan.count != null ? plan.count : plan.changes);
    const count = Number(value);
    return Number.isFinite(count) ? count : 0;
  }

  // Suggestions are applied only in memory. Nothing reaches DataProvider (or
  // analytics) until the user explicitly saves the reviewed rows.
  function applySavedRules() {
    const engine = window.VMCategoryRules;
    if (!parsed || !Array.isArray(parsed.rows) || !parsed.rows.length) {
      showStatus('Parse a statement first, then apply saved rules.', false);
      return;
    }
    if (!engine || typeof engine.planCategories !== 'function') {
      showStatus('Categorisation rules are unavailable.', true);
      return;
    }
    let plan;
    try {
      plan = engine.planCategories(parsed.rows, rules);
    } catch (error) {
      showStatus('Could not apply saved rules.', true);
      return;
    }
    const count = rulePlanChangeCount(plan);
    if (!count) {
      clearRulePlan();
      showStatus('No rows matched your saved rules.', false);
      return;
    }
    rulePlan = plan;
    if (plan && Array.isArray(plan.rows)) {
      parsed.rows = plan.rows;
    } else if (typeof engine.applyPlan === 'function') {
      const applied = engine.applyPlan(parsed.rows, plan);
      if (Array.isArray(applied)) parsed.rows = applied;
    }
    setRuleUndoVisible(true);
    renderPreview();
    showStatus('Applied ' + count + ' rule suggestion(s). Review before saving.', false);
  }

  function undoSavedRules() {
    const engine = window.VMCategoryRules;
    if (!parsed || !rulePlan || !engine || typeof engine.undoPlan !== 'function') {
      showStatus('No rule suggestions to undo.', true);
      return;
    }
    let restored;
    try {
      restored = engine.undoPlan(parsed.rows, rulePlan);
    } catch (error) {
      showStatus('Could not undo rule suggestions.', true);
      return;
    }
    const rows = Array.isArray(restored) ? restored
      : (restored && Array.isArray(restored.rows) ? restored.rows : null);
    if (rows) parsed.rows = rows;
    clearRulePlan();
    renderPreview();
    showStatus('Rule suggestions undone.', false);
  }

  function selectedRows() {
    return parsed ? parsed.rows.filter((row) => row.include) : [];
  }

  function cleanString(value) {
    return P().redact(String(value == null ? '' : value));
  }

  function buildTargetBatch() {
    const rows = selectedRows();
    const targets = [];
    if (isAccountsScope()) {
      const account = parsed.accountImport;
      if (!account || !account.include) throw new Error('Nothing to import.');
      const name = cleanString(account.name);
      if (!name) throw new Error('Enter a name for the imported account.');
      const balance = Number(account.balance);
      if (!Number.isFinite(balance)) throw new Error('Enter a valid account balance.');
      targets.push({
        store: 'accounts', mode: 'upsert', sourceKind: parsed.sourceKind,
        statementKey: parsed.statementKey,
        record: { name, type: account.type || 'bank', balance }
      });
    } else if (!rows.length) {
      throw new Error('Nothing to import.');
    } else if (isRowImport()) {
      if (!accounts.length) throw new Error('Create at least one account first, then import.');
      for (const row of rows) {
        const accountId = row.accountId || parsed.statementAccountId || accounts[0].id;
        if (!accounts.some((account) => account.id === accountId)) throw new Error('Choose a valid target account for every row.');
        // Generated fingerprints contain only an internal account id, date
        // and amount (no raw note): keep them out of redaction so the same
        // row is recognisable in a later, differently hashed file.
        const generatedKey = P().fingerprint({ accountId, date: row.date, amount: row.amount });
        const key = row.reference || generatedKey;
        targets.push({
          store: 'transactions',
          action: 'create',
          sourceKind: parsed.sourceKind,
          statementKey: key,
          record: {
            type: row.type === 'income' ? 'income' : 'expense',
            amount: Math.abs(Number(row.amount) || 0),
            accountId,
            date: row.date,
            category: categoryDefinitions().some(([value]) => value === row.category) ? row.category : 'other',
            note: cleanString(row.note),
            reference: row.reference ? cleanString(row.reference) : generatedKey,
            batchIdSource: 'statement-import'
          }
        });
      }
      // Re-rendering the review table replaces the checkbox, so the choice is
      // kept on parsed. The DOM value is only a fallback for older callers.
      const balanceCheckbox = $('importUpdateBalance');
      const updateBalance = parsed && typeof parsed.updateBalance === 'boolean'
        ? parsed.updateBalance
        : Boolean(balanceCheckbox && balanceCheckbox.checked);
      if (updateBalance) {
        const balanceAccountId = ($('importBalanceAccount') && $('importBalanceAccount').value) ||
          parsed.balanceAccountId || accounts[0].id;
        const balance = Number(parsed.summary && parsed.summary.closingBalance);
        if (!accounts.some((account) => account.id === balanceAccountId)) {
          throw new Error('Choose a valid account to update.');
        }
        if (!Number.isFinite(balance)) throw new Error('Enter a valid closing balance.');
        const signedBalance = closingBalanceFor(parsed.type, balance);
        targets.push({
          store: 'accounts', action: 'update', id: balanceAccountId, balance: signedBalance,
          sourceKind: parsed.sourceKind, statementKey: parsed.statementKey, record: {}
        });
      }
    } else {
      const summary = rows[0].summary || {};
      if (parsed.type === 'home-loan-csv') {
        targets.push({
          store: 'loans', mode: 'upsert', sourceKind: parsed.sourceKind, statementKey: parsed.statementKey,
          record: {
            kind: 'loan',
            name: cleanString(summary.name || (summary.lender || 'Home loan') + ' Home Loan'),
            loanType: 'home',
            principal: Number(summary.outstanding) || 0,
            annualRate: Number(summary.annualRate) || 0,
            monthsRemaining: Math.max(1, Math.round(Number(summary.monthsRemaining) || 0)),
            monthlyEmi: Number(summary.monthlyEmi) || 0,
            startDate: summary.startDate || new Date().toISOString().slice(0, 10)
          }
        });
      } else {
        targets.push({
          store: 'holdings', mode: 'upsert', sourceKind: parsed.sourceKind, statementKey: parsed.statementKey,
          record: {
            name: cleanString(summary.name || (parsed.type === 'ppf-csv' ? 'PPF (imported)' : 'EPF (imported)')),
            type: parsed.type === 'ppf-csv' ? 'ppf' : 'epf',
            invested: Number(summary.invested) || 0,
            currentValue: Number(summary.closing) || 0,
            note: cleanString('Imported from ' + TYPE_LABELS[parsed.type] + (summary.fy ? ' · ' + summary.fy : ''))
          }
        });
      }
    }
    const summary = parsed.summary || {};
    const allowed = ['institution', 'maskedId', 'closingBalance', 'lender', 'outstanding', 'annualRate',
      'monthsRemaining', 'monthlyEmi', 'invested', 'closing', 'fy', 'periodMonth'];
    const safeSummary = {};
    for (const key of allowed) {
      if (summary[key] != null) safeSummary[key] = typeof summary[key] === 'string' ? cleanString(summary[key]) : summary[key];
    }
    const auditRows = isAccountsScope()
      ? [{
        date: '', type: 'account', amount: Number(parsed.accountImport.balance) || 0,
        category: parsed.accountImport.type, note: cleanString(parsed.accountImport.name),
        reference: '', status: 'Account import'
      }]
      : rows.map((row) => ({
        date: row.date,
        type: row.type,
        amount: Number(row.amount) || 0,
        category: row.category,
        note: cleanString(row.note || (row.summary && row.summary.name) || ''),
        reference: cleanString(row.reference || ''),
        status: row.status
      }));
    return {
      batchId: window.crypto && crypto.randomUUID ? crypto.randomUUID() : undefined,
      sourceKind: parsed.sourceKind,
      statementType: parsed.type,
      importScope,
      fileHash: parsed.fileHash,
      periodMonth: parsed.periodMonth || nowMonth(),
      confidence: parsed.confidence,
      parseErrors: parsed.parseErrors || 0,
      summary: safeSummary,
      rows: auditRows,
      targets
    };
  }

  function notifySections() {
    ['vm:transactions-changed', 'vm:records-changed', 'vm:holdings-changed', 'vm:external-change']
      .forEach((name) => document.dispatchEvent(new Event(name)));
  }

  async function commitImport() {
    if (!parsed) { showStatus('Nothing to import.', true); return; }
    if (!window.DataProvider || !window.DataProvider.getSession || !window.DataProvider.getSession()) {
      showStatus('You must be signed in to import.', true);
      return;
    }
    const button = $('saveImportBtn');
    if (button) { button.disabled = true; button.textContent = 'Saving…'; }
    const count = isAccountsScope()
      ? (parsed.accountImport && parsed.accountImport.include ? 1 : 0)
      : selectedRows().length;
    try {
      const batch = buildTargetBatch();
      const result = await DataProvider.commitImportBatch(batch);
      lastBatch = result.batch;
      refreshUndoButton();
      notifySections();
      if (isAccountsScope()) {
        showStatus('Imported 1 account from the statement.', false);
      } else if (isRowImport()) {
        showStatus('Imported ' + count + ' transaction(s).', false);
      } else if (parsed.type === 'home-loan-csv') {
        showStatus('Imported loan summary (please edit details).', false);
      } else {
        showStatus('Imported holding summary (please edit details).', false);
      }
      await captureImport('approved', count);
      parsed = null;
      clearRulePlan();
      renderPreview();
    } catch (error) {
      showStatus(error && error.message ? error.message : 'Import failed.', true);
      await captureImport('failed', count);
    } finally {
      if (button) { button.disabled = false; }
      updateSaveButton();
    }
  }

  async function undoImport() {
    if (!lastBatch) { showStatus('No import to undo in this session.', true); return; }
    const button = $('undoImportBtn');
    if (!undoArmed) {
      undoArmed = true;
      refreshUndoButton();
      showStatus('Undo ' + batchDetails(lastBatch) + '. Click Confirm undo again to proceed.', false);
      return;
    }
    undoArmed = false;
    if (button) button.disabled = true;
    try {
      const undone = await DataProvider.rollbackImportBatch(lastBatch.batchId);
      lastBatch = null;
      refreshUndoButton();
      notifySections();
      const count = Object.values(undone.writtenIds || {}).reduce((sum, list) => sum + list.length, 0);
      showStatus('Undid last import. Restored ' + count + (count === 1 ? ' record.' : ' records.'), false);
    } catch (error) {
      showStatus(error && error.message ? error.message : 'Could not undo import.', true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function init() {
    const form = $('importForm');
    const fileInput = $('statementFile');
    const localeSel = $('statementLocale');
    if (form) form.addEventListener('change', applyFormChange);
    if (fileInput) fileInput.addEventListener('change', handleFileChange);
    if (localeSel) localeSel.addEventListener('change', onLocaleChange);
    const mapApply = $('mapApplyBtn');
    if (mapApply) mapApply.addEventListener('click', applyMapping);
    const mapRow = $('mapHeaderRow');
    if (mapRow) mapRow.addEventListener('change', () => {
      if (mapping) fillColumnSelects(mapping.rows, Number(mapRow.value) || 0, null);
    });
    const saveBtn = $('saveImportBtn');
    if (saveBtn) saveBtn.addEventListener('click', commitImport);
    const undoBtn = $('undoImportBtn');
    if (undoBtn) undoBtn.addEventListener('click', undoImport);
    const applyRulesBtn = $('applyRulesBtn');
    if (applyRulesBtn) applyRulesBtn.addEventListener('click', applySavedRules);
    const undoRulesBtn = $('undoRulesBtn');
    if (undoRulesBtn) undoRulesBtn.addEventListener('click', undoSavedRules);
    const cancelBtn = $('cancelImportBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', () => {
      clearRulePlan();
      if (window.VMModal) window.VMModal.close();
    });

    const buttons = [
      ['importAccountsBtn', 'accounts'], ['importTxBtn', 'transactions'],
      ['importStatementBtn', 'transactions'],
      ['importLoansBtn', 'loans'], ['importHoldingsBtn', 'investments']
    ];
    for (const [id, section] of buttons) {
      const el = $(id);
      if (el) el.addEventListener('click', () => openFor(section));
    }
    refreshUndoButton();
    setRuleUndoVisible(false);
  }

  window.VMStatementImport = { openFor, resetImport, commitImport, undoImport };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
