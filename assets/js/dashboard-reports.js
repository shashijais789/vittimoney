// dashboard-reports.js — local custom reports for the encrypted dashboard.
// The pure report engine does the filtering, grouping and CSV escaping; this
// module only reads records through DataProvider, renders the result and writes
// on explicit Save view / Delete view actions. No network, no analytics.

(function () {
  'use strict';

  const FAILURE = 'Report could not be built from your saved records.';
  const EMPTY = 'No transactions match these filters.';
  const DELETE_CONFIRM = 'Delete this saved report view?';
  const CSV_CONFIRM = 'This CSV is plaintext and may include notes. It is ' +
    'generated on this device, is not encrypted, and is never uploaded. Continue?';
  const COLUMNS = [
    { key: 'date', label: 'date' },
    { key: 'type', label: 'type' },
    { key: 'category', label: 'category' },
    { key: 'accountName', label: 'accountName' },
    { key: 'note', label: 'note' },
    { key: 'amount', label: 'amount' }
  ];
  const SELECT_IDS = ['reportAccount', 'reportCategory', 'reportType', 'reportGroup'];
  const DATE_IDS = ['reportFrom', 'reportTo'];

  let defaultsApplied = false;
  const touchedDates = new Set();
  let sourceTxns = [];
  let sourceAccounts = [];
  let savedViews = [];
  let refreshSeq = 0;

  // An explicit view action supersedes any in-flight read so a late response
  // cannot overwrite the state the user just changed. The apply button is
  // released here because the superseded refresh will skip its own finally.
  function supersedeRefresh() {
    refreshSeq += 1;
    const applyButton = document.getElementById('reportApplyBtn');
    if (applyButton) applyButton.disabled = false;
    return refreshSeq;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function num(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  function count(value) {
    const number = Math.round(num(value));
    return String(Math.max(0, number));
  }

  function money(value) {
    const safe = num(value);
    if (window.VittiCurrency && typeof window.VittiCurrency.formatINR === 'function') {
      return window.VittiCurrency.formatINR(safe, { digits: 0 });
    }
    return '₹' + safe.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  function pad(part) { return String(part).padStart(2, '0'); }

  function localIso(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function localToday() { return localIso(new Date()); }

  function localDaysAgo(days) {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return localIso(date);
  }

  function math() {
    const engine = window.VMReportMath;
    if (!engine || typeof engine.normalizeFilter !== 'function' ||
        typeof engine.filterTransactions !== 'function' ||
        typeof engine.summarize !== 'function' || typeof engine.toCsv !== 'function' ||
        typeof engine.safeFileName !== 'function') {
      throw new Error('Report engine unavailable');
    }
    return engine;
  }

  function valueOf(id) {
    const element = document.getElementById(id);
    return element ? String(element.value || '').trim() : '';
  }

  function currentFilter() {
    return {
      from: valueOf('reportFrom'),
      to: valueOf('reportTo'),
      accountId: valueOf('reportAccount'),
      category: valueOf('reportCategory'),
      type: valueOf('reportType'),
      groupBy: valueOf('reportGroup') || 'category'
    };
  }

  function setStatus(text) {
    const status = document.getElementById('reportStatus');
    if (status) status.textContent = text;
  }

  function setError(text) {
    const error = document.getElementById('reportError');
    if (error) error.textContent = text;
  }

  // Seed the date range once, from the local clock, and only where the user
  // has not edited a field. Defaults are never written back to storage.
  function applyDateDefaults() {
    if (defaultsApplied) return;
    DATE_IDS.forEach((id) => {
      const input = document.getElementById(id);
      if (!input || touchedDates.has(id) || String(input.value || '').trim()) return;
      input.value = id === 'reportFrom' ? localDaysAgo(90) : localToday();
    });
    defaultsApplied = true;
  }

  function populateSelect(id, options, placeholder) {
    const select = document.getElementById(id);
    if (!select) return;
    const previous = String(select.value || '');
    const known = options.some((option) => option.id === previous);
    const selected = known ? previous : '';
    let html = '<option value="">' + escapeHtml(placeholder) + '</option>';
    options.forEach((option) => {
      html += '<option value="' + escapeHtml(option.id) + '">' +
        escapeHtml(option.label) + '</option>';
    });
    select.innerHTML = html;
    select.value = selected;
  }

  function refreshOptions() {
    const accounts = sourceAccounts.map((account) => ({
      id: account && account.id != null ? String(account.id) : '',
      label: account && account.name ? String(account.name) : 'Unnamed account'
    })).filter((option) => option.id).sort((a, b) =>
      a.label.localeCompare(b.label));
    const categories = [];
    sourceTxns.forEach((txn) => {
      const category = txn && txn.category != null ? String(txn.category).trim() : '';
      if (category && categories.indexOf(category) === -1) categories.push(category);
    });
    categories.sort((a, b) => a.localeCompare(b));
    populateSelect('reportAccount', accounts, 'All accounts');
    populateSelect('reportCategory', categories.map((category) => ({
      id: category, label: categoryName(category)
    })), 'All categories');
  }

  function totalCard(key, label, value) {
    return '<div class="report-total" data-report-total="' + escapeHtml(key) + '">' +
      '<span class="report-total-label">' + escapeHtml(label) + '</span>' +
      '<span class="report-total-value">' + escapeHtml(value) + '</span></div>';
  }

  function renderTotals(summary) {
    const root = document.getElementById('reportTotals');
    if (!root) return;
    const row = summary || {};
    root.innerHTML = [
      totalCard('income', 'Income', money(row.totalIncome)),
      totalCard('expense', 'Expense', money(row.totalExpense)),
      totalCard('net', 'Net', money(row.net)),
      totalCard('count', 'Transactions', count(row.count))
    ].join('');
  }

  // Display-only labels: stored keys (food, expense, 2026-11, 2026-11-04)
  // stay unchanged in filters and CSV; the screen shows readable text.
  function categoryName(key) {
    const list = window.VMCategoryRules && window.VMCategoryRules.CATEGORIES;
    const found = Array.isArray(list) ? list.find((entry) => entry.key === key) : null;
    if (found) return found.label;
    const text = String(key == null ? '' : key).replace(/[-_]/g, ' ');
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  }

  function typeName(type) {
    if (type === 'income') return 'Income';
    if (type === 'expense') return 'Expense';
    return categoryName(type);
  }

  function dayName(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return String(iso || '');
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function monthName(ym) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    if (!m) return String(ym || '');
    return new Date(Number(m[1]), Number(m[2]) - 1, 1)
      .toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  }

  function groupName(label) {
    const select = document.getElementById('reportGroup');
    const by = select ? select.value : 'category';
    if (by === 'category') return categoryName(label);
    if (by === 'type') return typeName(label);
    if (by === 'month') return monthName(label);
    return label;
  }

  function renderGroups(groups) {
    const root = document.getElementById('reportGroups');
    if (!root) return;
    const list = Array.isArray(groups) ? groups : [];
    if (!list.length) {
      root.innerHTML = '';
      return;
    }
    root.innerHTML = list.map((group, index) => {
      const item = group || {};
      const key = item.key == null ? 'group-' + (index + 1) : String(item.key);
      const label = item.label == null || item.label === ''
        ? 'Group ' + (index + 1) : String(item.label);
      const line = (name, value) => '<div class="report-group-line"><span>' +
        escapeHtml(name) + '</span><span class="report-group-value">' +
        escapeHtml(value) + '</span></div>';
      return '<article class="report-group" data-report-group data-group-key="' +
        escapeHtml(key) + '"><h3 class="report-group-title">' + escapeHtml(groupName(label)) +
        '</h3>' + line('Income', money(item.income)) +
        line('Expense', money(item.expense)) + line('Net', money(item.net)) +
        line('Count', count(item.count)) + '</article>';
    }).join('');
  }

  function previewRow(row) {
    const item = row || {};
    const amount = item.signedAmount == null ? item.amount : item.signedAmount;
    return '<tr data-report-row><td>' + escapeHtml(dayName(item.date)) + '</td>' +
      '<td>' + escapeHtml(typeName(item.type)) + '</td>' +
      '<td>' + escapeHtml(categoryName(item.category)) + '</td>' +
      '<td>' + escapeHtml(item.accountName) + '</td>' +
      '<td class="report-note">' + escapeHtml(item.note) + '</td>' +
      '<td class="num">' + escapeHtml(money(amount)) + '</td></tr>';
  }

  function renderPreview(rows) {
    const root = document.getElementById('reportPreview');
    if (!root) return;
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) {
      root.innerHTML = '<p class="empty-state">' + escapeHtml(EMPTY) + '</p>';
      return;
    }
    const shown = list.slice(0, 50);
    let html = '<div class="report-table-wrap" role="region" ' +
      'aria-label="Report preview table" tabindex="0">' +
      '<table class="report-table"><caption>First ' + count(shown.length) +
      ' of ' + count(list.length) + ' matching transactions</caption><thead><tr>' +
      '<th scope="col">Date</th><th scope="col">Type</th>' +
      '<th scope="col">Category</th><th scope="col">Account</th>' +
      '<th scope="col">Note</th><th scope="col">Amount</th>' +
      '</tr></thead><tbody>' + shown.map(previewRow).join('') +
      '</tbody></table></div>';
    if (list.length > shown.length) {
      html += '<p class="dash-card-sub">Showing the first 50 matches. ' +
        'Export CSV for all ' + count(list.length) + ' rows.</p>';
    }
    root.innerHTML = html;
  }

  function renderViews(views) {
    savedViews = Array.isArray(views) ? views : [];
    const root = document.getElementById('reportViews');
    if (!root) return;
    if (!savedViews.length) {
      root.innerHTML = '<p class="dash-card-sub">No saved report views on this device.</p>';
      return;
    }
    root.innerHTML = '<p class="dash-card-sub">Saved views · encrypted on this device</p>' +
      savedViews.map((view) => {
        const item = view || {};
        const id = item.id == null ? '' : String(item.id);
        const name = item.name == null || item.name === '' ? 'Untitled view' : String(item.name);
        return '<div class="report-view" data-report-view-id="' + escapeHtml(id) + '">' +
          '<span class="report-view-name">' + escapeHtml(name) + '</span>' +
          '<span class="report-actions">' +
          '<button type="button" class="outline report-load" data-report-load="' +
          escapeHtml(id) + '" aria-label="Load report view ' + escapeHtml(name) +
          '">Load</button>' +
          '<button type="button" class="outline report-delete" data-report-delete="' +
          escapeHtml(id) + '" aria-label="Delete report view ' + escapeHtml(name) +
          '">Delete</button></span></div>';
      }).join('');
  }

  // Render the current filter from cached records. Reads happen only in
  // refresh(); filter changes and saved-view loads stay entirely on-device.
  function apply() {
    try {
      const filter = currentFilter();
      const engine = math();
      const rows = engine.filterTransactions(sourceTxns, sourceAccounts, filter);
      const summary = engine.summarize(rows, filter.groupBy);
      if (!Array.isArray(rows) || !summary || typeof summary !== 'object') {
        throw new Error('Invalid report result');
      }
      renderTotals(summary);
      renderGroups(summary.groups);
      renderPreview(rows);
      setStatus(count(rows.length) + (rows.length === 1 ? ' matching transaction' : ' matching transactions') + ' · local only');
      setError('');
    } catch (failure) {
      setError(FAILURE);
      setStatus('Unavailable · local only');
      const root = document.getElementById('reportPreview');
      if (root) root.innerHTML = '';
    }
  }

  async function refresh() {
    const button = document.getElementById('reportApplyBtn');
    const seq = ++refreshSeq;
    if (button) button.disabled = true;
    try {
      const [txns, accounts, views] = await Promise.all([
        window.DataProvider.listTransactions(),
        window.DataProvider.listAccounts(),
        window.DataProvider.listReports()
      ]);
      if (seq !== refreshSeq) return;
      sourceTxns = Array.isArray(txns) ? txns : [];
      sourceAccounts = Array.isArray(accounts) ? accounts : [];
      applyDateDefaults();
      refreshOptions();
      renderViews(views);
      apply();
    } catch (failure) {
      if (seq !== refreshSeq) return;
      setError(FAILURE);
      setStatus('Unavailable · local only');
      const root = document.getElementById('reportPreview');
      if (root) root.innerHTML = '';
    } finally {
      if (seq === refreshSeq) {
        if (button) button.disabled = false;
        document.dispatchEvent(new Event('vm:reports-refreshed'));
      }
    }
  }

  async function saveView() {
    const nameInput = document.getElementById('reportName');
    const name = nameInput ? String(nameInput.value || '').trim() : '';
    const button = document.getElementById('reportSaveBtn');
    if (!name || name.length > 60) {
      setError('Enter a saved view name of 1 to 60 characters.');
      return;
    }
    const seq = supersedeRefresh();
    if (button) button.disabled = true;
    try {
      const filter = math().normalizeFilter(currentFilter());
      await window.DataProvider.saveReport({ name, filter });
      const views = await window.DataProvider.listReports();
      if (seq !== refreshSeq) return;
      if (nameInput) nameInput.value = '';
      setError('');
      setStatus('Saved locally · encrypted on this device');
      renderViews(views);
    } catch (failure) {
      if (seq === refreshSeq) setError(FAILURE);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function loadView(view) {
    supersedeRefresh();
    const filter = (view && view.filter) || {};
    const values = {
      reportFrom: filter.from,
      reportTo: filter.to,
      reportAccount: filter.accountId,
      reportCategory: filter.category,
      reportType: filter.type,
      reportGroup: filter.groupBy || 'category'
    };
    Object.keys(values).forEach((id) => {
      const element = document.getElementById(id);
      if (!element) return;
      const value = values[id] == null ? '' : String(values[id]);
      element.value = value;
      if (DATE_IDS.indexOf(id) !== -1) touchedDates.add(id);
    });
    apply();
    setStatus('Loaded saved view · local only');
  }

  // Presets fill the same filter fields a user would, then apply. They never
  // save anything; the user can still adjust and Save view afterwards.
  async function applyPreset(name) {
    const first = new Date();
    first.setDate(1);
    const from = localIso(first);
    const to = localToday();
    const values = {
      'month-spend': { reportFrom: from, reportTo: to, reportType: 'expense', reportGroup: 'category' },
      'category-trend': { reportFrom: localDaysAgo(90), reportTo: to, reportGroup: 'category' },
      'account-statement': { reportFrom: localDaysAgo(90), reportTo: to, reportGroup: 'month' }
    }[name];
    if (!values) return;
    Object.keys(values).forEach((id) => {
      const element = document.getElementById(id);
      if (!element) return;
      element.value = values[id];
      if (DATE_IDS.indexOf(id) !== -1) touchedDates.add(id);
    });
    await refresh();
    setStatus('Preset applied · local only · adjust the filters or save the view');
  }

  async function deleteView(id) {
    const ok = window.VMModal
      ? await window.VMModal.confirm({ title: 'Delete report view', message: DELETE_CONFIRM, confirmLabel: 'Delete', danger: true })
      : window.confirm(DELETE_CONFIRM);
    if (!ok) return;
    const seq = supersedeRefresh();
    const button = document.querySelector('[data-report-delete="' +
      String(id).replace(/["\\]/g, '\\$&') + '"]');
    if (button) button.disabled = true;
    try {
      await window.DataProvider.deleteReport(id);
      const views = await window.DataProvider.listReports();
      if (seq !== refreshSeq) return;
      renderViews(views);
      setStatus('Saved view deleted · local only');
    } catch (failure) {
      if (seq === refreshSeq) setError(FAILURE);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function downloadCsv() {
    try {
      const engine = math();
      const rows = engine.filterTransactions(sourceTxns, sourceAccounts, currentFilter());
      const csv = '\uFEFF' + engine.toCsv(rows, COLUMNS);
      const today = localToday();
      let safe = '';
      try { safe = String(engine.safeFileName(today) || ''); } catch (failure) { safe = today; }
      let filename = 'vittimoney-report-' + today + '.csv';
      if (/^vittimoney-report-.*\.csv$/i.test(safe)) filename = safe;
      else if (/^\d{4}-\d{2}-\d{2}$/.test(safe)) {
        filename = 'vittimoney-report-' + safe + '.csv';
      }
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      // Keep the blob URL alive past the click: Safari/Firefox can cancel a
      // download revoked in the same task.
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus('CSV downloaded locally · ' + count(rows.length) +
        ' rows · not uploaded');
      setError('');
    } catch (failure) {
      setError(FAILURE);
    }
  }

  async function exportCsv() {
    const ok = window.VMModal
      ? await window.VMModal.confirm({ title: 'Download CSV', message: CSV_CONFIRM, confirmLabel: 'Download CSV', danger: false })
      : window.confirm(CSV_CONFIRM);
    if (!ok) return;
    downloadCsv();
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !document.getElementById('reportPreview')) return;

    DATE_IDS.forEach((id) => {
      const input = document.getElementById(id);
      if (!input) return;
      const touch = () => touchedDates.add(id);
      input.addEventListener('input', touch);
      input.addEventListener('change', touch);
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        touch();
        refresh();
      });
    });

    const nameInput = document.getElementById('reportName');
    if (nameInput) {
      nameInput.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        refresh();
      });
    }

    SELECT_IDS.forEach((id) => {
      const select = document.getElementById(id);
      if (!select) return;
      select.addEventListener('change', refresh);
      select.addEventListener('blur', refresh);
    });

    const applyBtn = document.getElementById('reportApplyBtn');
    if (applyBtn) applyBtn.addEventListener('click', refresh);
    const presetsRoot = document.getElementById('reportPresets');
    if (presetsRoot) {
      presetsRoot.addEventListener('click', (event) => {
        const target = event.target;
        const button = target && target.closest ? target.closest('[data-report-preset]') : null;
        if (!button || !presetsRoot.contains(button)) return;
        applyPreset(button.getAttribute('data-report-preset'));
      });
    }
    const saveBtn = document.getElementById('reportSaveBtn');
    if (saveBtn) saveBtn.addEventListener('click', saveView);
    const exportBtn = document.getElementById('reportExportBtn');
    if (exportBtn) exportBtn.addEventListener('click', exportCsv);

    const viewsRoot = document.getElementById('reportViews');
    if (viewsRoot) {
      viewsRoot.addEventListener('click', (event) => {
        const target = event.target;
        const button = target && target.closest ? target.closest('button') : null;
        if (!button || !viewsRoot.contains(button)) return;
        const id = button.getAttribute('data-report-load') ||
          button.getAttribute('data-report-delete');
        if (id == null) return;
        if (button.classList.contains('report-load')) {
          const view = savedViews.find((item) => item && String(item.id) === String(id));
          if (view) loadView(view);
        } else if (button.classList.contains('report-delete')) {
          deleteView(id);
        }
      });
    }

    document.addEventListener('vm:records-changed', refresh);
    if (window.VittiCurrency && typeof window.VittiCurrency.onChange === 'function') {
      window.VittiCurrency.onChange(refresh);
    }
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
