(async function() {
  const ready = await window.AppReady;
  // AppReady is false when we're being redirected to the login screen, and
  // 'error' when local storage is unavailable — nothing to render in that case.
  if (ready !== true) return;

  let currencySymbol = window.VittiCurrency ? window.VittiCurrency.symbol : '₹';
  if (window.VittiCurrency) {
    window.VittiCurrency.onChange(function() {
      currencySymbol = window.VittiCurrency.symbol;
      render();
      if (window.VMPlanRender) window.VMPlanRender();
    });
  }

  function formatMoney(n) {
    if (window.VittiCurrency) return window.VittiCurrency.formatINR(n);
    if (n == null || isNaN(n)) n = 0;
    const neg = n < 0;
    const abs = Math.abs(n);
    const [intPart, decPart] = abs.toFixed(2).split('.');
    const last3 = intPart.slice(-3);
    const rest = intPart.slice(0, -3);
    let out = currencySymbol;
    if (rest) out += rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
    else out += last3;
    out += '.' + decPart;
    return (neg ? '−' : '') + out;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  const ACCOUNT_TYPES = { bank: 'Bank', cash: 'Cash', credit: 'Credit card', investment: 'Investment', loan: 'Loan' };
  // Investment and loan accounts belong in their dedicated encrypted stores;
  // creating them through the generic account form made them invisible there.
  const FORM_ACCOUNT_TYPES = new Set(['bank', 'cash', 'credit']);
  const CATEGORY_LABELS = {
    food: 'Food & dining', transport: 'Transport', shopping: 'Shopping',
    bills: 'Bills & utilities', health: 'Health', entertainment: 'Entertainment',
    salary: 'Salary', other: 'Other'
  };
  const LIABILITY_TYPES = new Set(['credit', 'loan']);
  const TX_LIMIT = 8;

  let accounts = [];
  let transactions = [];
  let editingAccountId = null;
  let editingTxId = null;
  let txFilters = { search: '', type: 'all', category: 'all', month: 'all', showAll: false };

  const $ = (id) => document.getElementById(id);

  function balanceDelta(type, amount) {
    return type === 'income' ? amount : -amount;
  }

  function todayString() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function ensureOption(select, value, label) {
    if (!value) return;
    const exists = Array.from(select.options).some((o) => o.value === value);
    if (!exists) select.add(new Option(label || value, value));
  }

  function prettyCategory(value) {
    const key = String(value || 'other');
    return CATEGORY_LABELS[key] || key.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function monthLabel(value) {
    const parts = String(value || '').split('-');
    if (parts.length !== 2) return value;
    const date = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleString('default', { month: 'short', year: 'numeric' });
  }

  function fillFilterOptions(select, values, allLabel, labelFor, selected) {
    select.innerHTML = '';
    select.add(new Option(allLabel, 'all'));
    values.forEach((value) => select.add(new Option(labelFor(value), value)));
    const next = values.includes(selected) ? selected : 'all';
    select.value = next;
    return next;
  }

  function populateTxFilterOptions() {
    const categories = Array.from(new Set(transactions.map((t) => String(t.category || 'other')))).sort();
    const months = Array.from(new Set(transactions
      .map((t) => String(t.date || '').slice(0, 7))
      .filter((month) => /^\d{4}-\d{2}$/.test(month)))).sort().reverse();
    txFilters.category = fillFilterOptions(
      $('txCategoryFilter'), categories, 'All categories', prettyCategory, txFilters.category
    );
    txFilters.month = fillFilterOptions(
      $('txMonthFilter'), months, 'All months', monthLabel, txFilters.month
    );
  }

  function matchesTxFilters(txn) {
    if (txFilters.type !== 'all' && txn.type !== txFilters.type) return false;
    if (txFilters.category !== 'all' && String(txn.category || 'other') !== txFilters.category) return false;
    if (txFilters.month !== 'all' && String(txn.date || '').slice(0, 7) !== txFilters.month) return false;
    const terms = txFilters.search.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return true;
    const account = accounts.find((a) => a.id === txn.accountId);
    const haystack = [txn.category, txn.note, txn.date, txn.amount, account && account.name]
      .join(' ').toLowerCase();
    return terms.every((term) => haystack.includes(term));
  }

  function filteredTransactions() {
    return transactions.filter(matchesTxFilters).sort((a, b) => (
      String(b.date || '').localeCompare(String(a.date || ''))
      || String(b.id || '').localeCompare(String(a.id || ''))
    ));
  }

  function hasActiveTxFilters() {
    return txFilters.search !== '' || txFilters.type !== 'all'
      || txFilters.category !== 'all' || txFilters.month !== 'all' || txFilters.showAll;
  }

  function setAccountFormVisible(show) {
    const btn = $('addAccountBtn');
    btn.setAttribute('aria-expanded', String(show));
    if (show) {
      window.VMModal.open({
        title: $('accountFormTitle').textContent,
        element: $('accountForm'),
        focus: '#accName',
        onClose: hideAccountForm
      });
    } else if (window.VMModal.isOpen()) {
      window.VMModal.close(true);
    }
  }

  function setTxFormVisible(show) {
    const btn = $('addTxBtn');
    btn.setAttribute('aria-expanded', String(show));
    if (show) {
      window.VMModal.open({
        title: $('txFormTitle').textContent,
        element: $('txForm'),
        focus: '#txAmount',
        onClose: hideTxForm
      });
    } else if (window.VMModal.isOpen()) {
      window.VMModal.close(true);
    }
  }

  function populateAccountSelect() {
    const sel = $('txAccount');
    if (!sel) return;
    const selected = sel.value;
    sel.innerHTML = accounts.map((a) => (
      `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`
    )).join('');
    if (selected && accounts.some((a) => a.id === selected)) sel.value = selected;
  }

  async function adjustBalance(accountId, delta) {
    if (!delta) return;
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Account not found for balance update.');
    acc.balance = (acc.balance || 0) + delta;
    return await DataProvider.saveAccount(acc);
  }

  async function load() {
    accounts = await DataProvider.listAccounts();
    accounts.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    transactions = await DataProvider.listTransactions();
    populateTxFilterOptions();
    render();
    // The budget section derives its actuals from transactions; keep it in
    // sync after any add/edit/delete without coupling the two modules.
    document.dispatchEvent(new Event('vm:transactions-changed'));
  }

  function render() {
    const profile = DataProvider.getSession();
    document.getElementById('welcomeTitle').textContent = 'Hi, ' + (profile ? profile.name : 'there');
    document.getElementById('welcomeSub').textContent = 'Here is your financial snapshot.';

    // Net worth
    let assets = 0, liabilities = 0;
    for (const a of accounts) {
      const bal = a.balance || 0;
      if (LIABILITY_TYPES.has(a.type)) liabilities += Math.abs(bal);
      else assets += bal;
    }
    document.getElementById('netWorth').textContent = formatMoney(assets - liabilities);
    document.getElementById('totalAssets').textContent = formatMoney(assets);
    document.getElementById('totalLiabilities').textContent = formatMoney(liabilities);

    // This month
    const now = new Date();
    const ym = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    document.getElementById('monthLabel').textContent = now.toLocaleString('default', { month: 'long', year: 'numeric' });
    let income = 0, expense = 0;
    for (const t of transactions) {
      if (!t.date || !t.date.startsWith(ym)) continue;
      if (t.type === 'income') income += (t.amount || 0);
      else expense += (t.amount || 0);
    }
    document.getElementById('monthIncome').textContent = formatMoney(income);
    document.getElementById('monthExpense').textContent = formatMoney(expense);
    const net = income - expense;
    const netEl = document.getElementById('monthNet');
    netEl.textContent = formatMoney(net);
    netEl.className = 'dash-mini-val ' + (net >= 0 ? 'positive' : 'negative');

    // Accounts list
    const accList = $('accountsList');
    if (accounts.length === 0) {
      accList.innerHTML = '<p class="empty-state">No accounts yet. Add one to get started.</p>';
    } else {
      accList.innerHTML = accounts.map(a => {
        const bal = a.balance || 0;
        const cls = LIABILITY_TYPES.has(a.type) ? 'negative' : 'positive';
        const label = escapeHtml(a.name || 'account');
        return `<div class="account-row">
          <div class="account-info">
            <span class="account-name">${label}</span>
            <span class="account-type">${escapeHtml(ACCOUNT_TYPES[a.type] || a.type)}</span>
          </div>
          <span class="account-balance ${cls}">${formatMoney(bal)}</span>
          <div class="row-actions">
            <button class="row-action sm" data-edit-account="${escapeHtml(a.id)}" title="Edit" aria-label="Edit account: ${label}">Edit</button>
            <button class="danger sm" data-del-account="${escapeHtml(a.id)}" title="Delete" aria-label="Delete account: ${label}">&times;</button>
          </div>
        </div>`;
      }).join('');
      accList.querySelectorAll('[data-edit-account]').forEach(btn => {
        btn.addEventListener('click', () => {
          const account = accounts.find(a => a.id === btn.dataset.editAccount);
          if (account) showAccountForm(account);
        });
      });
      accList.querySelectorAll('[data-del-account]').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this account and its transactions?')) return;
          await DataProvider.deleteAccount(btn.dataset.delAccount);
          await load();
        });
      });
    }

    // Transactions list
    renderTransactions();

    // Keep the transaction account dropdown in sync with account edits.
    populateAccountSelect();
  }

  function renderTransactions() {
    const txList = $('txList');
    const matches = filteredTransactions();
    const shown = txFilters.showAll ? matches : matches.slice(0, TX_LIMIT);

    $('txCount').textContent = matches.length
      ? 'Showing ' + shown.length + ' of ' + matches.length + ' transactions'
      : (transactions.length ? 'No transactions match these filters.' : 'No transactions yet.');
    $('txShowAll').hidden = matches.length <= TX_LIMIT;
    $('txShowAll').textContent = txFilters.showAll ? 'Show fewer' : 'Show all (' + matches.length + ')';
    $('txReset').hidden = !hasActiveTxFilters();

    if (!shown.length) {
      txList.innerHTML = '<p class="empty-state">'
        + (transactions.length ? 'No transactions match these filters.' : 'No transactions yet.')
        + '</p>';
      return;
    }

    txList.innerHTML = shown.map(t => {
      const acc = accounts.find(a => a.id === t.accountId);
      const cls = t.type === 'income' ? 'positive' : 'negative';
      const sign = t.type === 'income' ? '+' : '−';
      const categoryLabel = prettyCategory(t.category);
      const label = escapeHtml(categoryLabel) + ' on ' + escapeHtml(t.date || 'unknown date');
      return `<div class="tx-row">
        <div class="tx-info">
          <span class="tx-cat">${escapeHtml(categoryLabel)}</span>
          <span class="tx-note">${escapeHtml(t.note || '')}</span>
          <span class="tx-meta">${escapeHtml(acc ? acc.name : '')} · ${escapeHtml(t.date || '')}</span>
        </div>
        <span class="tx-amount ${cls}">${sign}${formatMoney(t.amount || 0)}</span>
        <div class="row-actions">
          <button class="row-action sm" data-edit-tx="${escapeHtml(t.id)}" title="Edit" aria-label="Edit transaction: ${label}">Edit</button>
          <button class="danger sm" data-del-tx="${escapeHtml(t.id)}" title="Delete" aria-label="Delete transaction: ${label}">&times;</button>
        </div>
      </div>`;
    }).join('');
    txList.querySelectorAll('[data-edit-tx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tx = transactions.find(t => t.id === btn.dataset.editTx);
        if (tx) showTxForm(tx);
      });
    });
    txList.querySelectorAll('[data-del-tx]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const txId = btn.dataset.delTx;
        const tx = transactions.find(t => t.id === txId);
        const err = $('txDeleteError');
        err.textContent = '';
        err.hidden = true;
        if (!confirm('Delete this transaction?')) return;

        // A failed write can leave the balance half-adjusted in memory. Always
        // rebuild from the persisted records after a failure, but never let a
        // second failure escape the click handler.
        async function reconcile() {
          try {
            await load();
            return true;
          } catch (e) {
            return false;
          }
        }
        function showError(message, reloaded) {
          err.textContent = message + (reloaded ? '' : ' The dashboard could not be refreshed from saved records; reload the page before trying again.');
          err.hidden = false;
        }

        try {
          if (tx) await adjustBalance(tx.accountId, -balanceDelta(tx.type, tx.amount || 0));
        } catch (balanceErr) {
          const reloaded = await reconcile();
          showError(
            'Could not delete the transaction: the account balance could not be updated. '
            + (balanceErr && balanceErr.message ? balanceErr.message : 'Unknown error')
            + '. Please try again.',
            reloaded
          );
          return;
        }

        try {
          await DataProvider.deleteTransaction(txId);
        } catch (deleteErr) {
          let rollbackErr = null;
          if (tx) {
            try {
              await adjustBalance(tx.accountId, balanceDelta(tx.type, tx.amount || 0));
            } catch (e) {
              rollbackErr = e;
            }
          }
          const reloaded = await reconcile();
          const detail = deleteErr && deleteErr.message ? deleteErr.message : 'Unknown error';
          let message;
          if (rollbackErr) {
            message = 'Could not delete the transaction: ' + detail
              + '. Your account balance could NOT be restored automatically; please check the account balance. '
              + 'The balance could not be restored, so do not assume the undo succeeded. '
              + 'Restore error: ' + (rollbackErr.message || 'unknown error') + '.';
          } else if (tx) {
            message = 'Could not delete the transaction. Your account balance was restored; please try again. ' + detail;
          } else {
            message = 'Could not delete the transaction. ' + detail;
          }
          showError(message, reloaded);
          return;
        }

        try {
          await load();
        } catch (loadErr) {
          const reloaded = await reconcile();
          showError(
            'The transaction may have been deleted, but the dashboard could not be refreshed. '
            + (loadErr && loadErr.message ? loadErr.message : 'Unknown error') + '.',
            reloaded
          );
        }
      });
    });
  }

  // Add / edit account
  function showAccountForm(account) {
    editingAccountId = account ? account.id : null;
    $('accountFormTitle').textContent = account ? 'Edit account' : 'New account';
    $('saveAccountBtn').textContent = account ? 'Save changes' : 'Save';
    $('accName').value = account ? (account.name || '') : '';
    const currentType = account && FORM_ACCOUNT_TYPES.has(account.type) ? account.type : 'bank';
    if (account && FORM_ACCOUNT_TYPES.has(account.type)) {
      ensureOption($('accType'), account.type, ACCOUNT_TYPES[account.type]);
    }
    $('accType').value = currentType;
    $('accBalance').value = account ? (account.balance || 0) : '';
    $('accountError').textContent = account && !FORM_ACCOUNT_TYPES.has(account.type)
      ? 'This older account type is no longer available. Choose a current type to save it.'
      : '';
    setAccountFormVisible(true);
  }

  function hideAccountForm() {
    editingAccountId = null;
    $('accountFormTitle').textContent = 'New account';
    $('saveAccountBtn').textContent = 'Save';
    $('accName').value = '';
    $('accType').value = 'bank';
    $('accBalance').value = '';
    $('accountError').textContent = '';
    setAccountFormVisible(false);
  }

  $('addAccountBtn').addEventListener('click', () => showAccountForm(null));
  $('addAccountPencil').addEventListener('click', () => showAccountForm(null));
  $('editNetWorthPencil').addEventListener('click', () => showAccountForm(null));
  $('cancelAccountBtn').addEventListener('click', hideAccountForm);
  $('accountForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('accName').value.trim();
    const type = $('accType').value;
    const rawBalance = $('accBalance').value;
    const balance = rawBalance === '' ? 0 : Number(rawBalance);
    const err = $('accountError');
    err.textContent = '';
    if (!name) { err.textContent = 'Please enter an account name.'; $('accName').focus(); return; }
    if (!FORM_ACCOUNT_TYPES.has(type)) { err.textContent = 'Choose a valid account type.'; $('accType').focus(); return; }
    if (!Number.isFinite(balance)) { err.textContent = 'Enter a valid balance.'; $('accBalance').focus(); return; }
    const existing = editingAccountId ? accounts.find(a => a.id === editingAccountId) : null;
    if (editingAccountId && !existing) { err.textContent = 'This account is no longer available.'; return; }
    const record = Object.assign({}, existing || {}, { name, type, balance });
    const btn = $('saveAccountBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      await DataProvider.saveAccount(record);
      hideAccountForm();
      await load();
    } catch (e) {
      err.textContent = e.message || 'Could not save account.';
    } finally {
      btn.disabled = false;
      btn.textContent = editingAccountId ? 'Save changes' : 'Save';
    }
  });

  // Add / edit transaction
  // Never open an empty transaction form: without an account, saving is
  // impossible. Send the user straight to the account form with an explanation.
  function requestTxForm(tx) {
    if (!tx && !accounts.length) {
      showAccountForm(null);
      $('accountError').textContent = 'Add an account first, then record a transaction.';
      return;
    }
    showTxForm(tx);
  }

  function showTxForm(tx) {
    editingTxId = tx ? tx.id : null;
    $('txFormTitle').textContent = tx ? 'Edit transaction' : 'New transaction';
    $('saveTxBtn').textContent = tx ? 'Save changes' : 'Save';
    $('txError').textContent = '';
    $('txType').value = tx ? (tx.type || 'expense') : 'expense';
    $('txAmount').value = tx ? (tx.amount || '') : '';
    populateAccountSelect();
    if (tx) {
      $('txAccount').value = tx.accountId;
      if (!$('txAccount').value) $('txError').textContent = 'The account for this transaction is no longer available.';
    } else if (accounts.length) {
      $('txAccount').value = $('txAccount').options[0].value;
    }
    $('txDate').value = tx ? (tx.date || '') : todayString();
    if (tx) ensureOption($('txCategory'), tx.category, prettyCategory(tx.category));
    $('txCategory').value = tx ? (tx.category || 'other') : 'food';
    $('txNote').value = tx ? (tx.note || '') : '';
    setTxFormVisible(true);
  }

  function hideTxForm() {
    editingTxId = null;
    $('txFormTitle').textContent = 'New transaction';
    $('saveTxBtn').textContent = 'Save';
    $('txType').value = 'expense';
    $('txAmount').value = '';
    $('txDate').value = '';
    $('txCategory').value = 'food';
    $('txNote').value = '';
    $('txError').textContent = '';
    setTxFormVisible(false);
  }

  $('txSearch').addEventListener('input', (event) => {
    txFilters.search = event.target.value;
    txFilters.showAll = false;
    renderTransactions();
  });
  [['txTypeFilter', 'type'], ['txCategoryFilter', 'category'], ['txMonthFilter', 'month']]
    .forEach(([id, key]) => {
      $(id).addEventListener('change', (event) => {
        txFilters[key] = event.target.value;
        txFilters.showAll = false;
        renderTransactions();
      });
    });
  $('txReset').addEventListener('click', () => {
    txFilters = { search: '', type: 'all', category: 'all', month: 'all', showAll: false };
    $('txSearch').value = '';
    $('txTypeFilter').value = 'all';
    $('txCategoryFilter').value = 'all';
    $('txMonthFilter').value = 'all';
    renderTransactions();
  });
  $('txShowAll').addEventListener('click', () => {
    txFilters.showAll = !txFilters.showAll;
    renderTransactions();
  });

  $('addTxBtn').addEventListener('click', () => requestTxForm(null));
  $('addTxPencil').addEventListener('click', () => requestTxForm(null));
  $('editInsightsPencil').addEventListener('click', () => requestTxForm(null));
  $('cancelTxBtn').addEventListener('click', hideTxForm);
  $('txForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const type = $('txType').value;
    const amount = Number($('txAmount').value);
    const accountId = $('txAccount').value;
    const date = $('txDate').value;
    const category = $('txCategory').value;
    const note = $('txNote').value.trim();
    const err = $('txError');
    err.textContent = '';
    if (!Number.isFinite(amount) || amount <= 0) { err.textContent = 'Please enter an amount greater than zero.'; $('txAmount').focus(); return; }
    if (!accountId || !accounts.some(a => a.id === accountId)) { err.textContent = 'Add an account first, then record the transaction against it.'; return; }
    if (!date) { err.textContent = 'Please choose a date.'; $('txDate').focus(); return; }
    const editing = editingTxId ? transactions.find(t => t.id === editingTxId) : null;
    if (editingTxId && !editing) { err.textContent = 'This transaction is no longer available.'; return; }

    const record = Object.assign({}, editing || {}, { type, amount, accountId, date, category, note });
    const nextDelta = balanceDelta(type, amount);
    const oldDelta = editing ? balanceDelta(editing.type, editing.amount || 0) : 0;
    const btn = $('saveTxBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      if (editing) {
        if (editing.accountId === accountId) {
          await adjustBalance(accountId, nextDelta - oldDelta);
        } else {
          await adjustBalance(editing.accountId, -oldDelta);
          await adjustBalance(accountId, nextDelta);
        }
        try {
          await DataProvider.saveTransaction(record);
        } catch (saveErr) {
          // Revert balance changes
          if (editing.accountId === accountId) {
            await adjustBalance(accountId, oldDelta - nextDelta);
          } else {
            await adjustBalance(accountId, -nextDelta);
            await adjustBalance(editing.accountId, oldDelta);
          }
          throw saveErr;
        }
      } else {
        await adjustBalance(accountId, nextDelta);
        try {
          await DataProvider.saveTransaction(record);
        } catch (saveErr) {
          await adjustBalance(accountId, -nextDelta);
          throw saveErr;
        }
      }
      hideTxForm();
      await load();
    } catch (e) {
      err.textContent = e.message || 'Could not save transaction.';
    } finally {
      btn.disabled = false;
      btn.textContent = editingTxId ? 'Save changes' : 'Save';
    }
  });

  // Lock
  document.getElementById('lockBtn').addEventListener('click', () => {
    DataProvider.lock();
    window.location.replace((window.VM_BASE || '') + 'login/index.html');
  });

  function downloadJson(json, filename) {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    // Some browsers need the anchor connected before a programmatic click.
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Safari/Firefox can cancel a download if its blob URL is revoked in the
    // same task as the click. Keep it alive well past the download, then let
    // the timer reclaim it.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  const fileDate = new Date().toISOString().slice(0, 10);

  // Export (plaintext — kept for backward compatibility). The confirmation
  // must name the risk before any readable JSON leaves the browser.
  document.getElementById('exportBtn').addEventListener('click', async () => {
    const agreed = window.confirm(
      'Export plaintext JSON? This file is readable by anyone who gets it and ' +
      'includes your profile and all stored records. It is NOT an encrypted ' +
      'backup. To move your data to another device, choose "Export encrypted ' +
      'backup" instead.'
    );
    if (!agreed) return;
    downloadJson(await DataProvider.exportAll(), 'vittimoney-export-' + fileDate + '.json');
  });

  // Export (encrypted with the unlocked profile key)
  document.getElementById('exportEncryptedBtn').addEventListener('click', async () => {
    downloadJson(
      await DataProvider.exportEncryptedBackup(),
      'vittimoney-encrypted-backup-' + fileDate + '.json'
    );
  });

  // Import
  document.getElementById('importBtn').addEventListener('click', () => {
    document.getElementById('importFile').click();
  });
  document.getElementById('importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const status = document.getElementById('importStatus');
    status.className = 'error';
    status.textContent = '';
    try {
      const text = await file.text();
      const count = await DataProvider.importAll(text);
      status.className = 'error status-ok';
      status.textContent = 'Imported ' + count + ' record' + (count === 1 ? '' : 's') + '.';
      await load();
    } catch (err) {
      status.className = 'error';
      status.textContent = 'Import failed: ' + (err.message || 'unknown error');
    }
    e.target.value = '';
  });

  // Encrypted import: the file is read locally and held only until the user
  // supplies a secret; a wrong secret is rejected before anything is written.
  let pendingEncryptedFile = null;
  const encryptedForm = $('encryptedImportForm');
  const encryptedStatus = $('encryptedImportStatus');
  const encryptedBtn = $('importEncryptedBtn');
  const encryptedSecret = $('encryptedImportSecret');
  function hideEncryptedImport() {
    encryptedForm.style.display = 'none';
    pendingEncryptedFile = null;
    encryptedSecret.value = '';
  }
  encryptedBtn.addEventListener('click', () => $('importEncryptedFile').click());
  $('importEncryptedFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) {
      hideEncryptedImport();
      e.target.value = '';
      return;
    }
    pendingEncryptedFile = null;
    encryptedStatus.textContent = '';
    $('encryptedImportFileHelp').textContent = 'Selected file: ' + file.name;
    try {
      pendingEncryptedFile = await file.text();
      encryptedForm.style.display = 'block';
      encryptedSecret.value = '';
      encryptedSecret.focus();
    } catch (err) {
      encryptedStatus.textContent = 'Could not read that file: ' + (err.message || 'unknown error');
      hideEncryptedImport();
    }
    e.target.value = '';
  });
  $('cancelEncryptedImportBtn').addEventListener('click', () => {
    hideEncryptedImport();
    encryptedStatus.textContent = '';
  });
  $('confirmEncryptedImportBtn').addEventListener('click', async () => {
    const secret = encryptedSecret.value;
    const btn = $('confirmEncryptedImportBtn');
    encryptedStatus.textContent = '';
    if (!pendingEncryptedFile) {
      encryptedStatus.textContent = 'Choose an encrypted backup file first.';
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Decrypting...';
    try {
      const count = await DataProvider.importEncryptedBackup(pendingEncryptedFile, secret);
      encryptedStatus.className = 'error status-ok';
      encryptedStatus.textContent = 'Imported ' + count + ' record' + (count === 1 ? '' : 's') + '.';
      hideEncryptedImport();
      await load();
    } catch (err) {
      encryptedStatus.className = 'error';
      encryptedStatus.textContent = (err.message || 'unknown error');
    } finally {
      encryptedSecret.value = '';
      btn.disabled = false;
      btn.textContent = 'Decrypt and import';
    }
  });

  // Delete profile
  document.getElementById('deleteProfileBtn').addEventListener('click', () => {
    document.getElementById('deleteProfileForm').style.display = 'block';
    document.getElementById('deleteProfileBtn').style.display = 'none';
    document.getElementById('deletePass').focus();
  });
  document.getElementById('cancelDeleteBtn').addEventListener('click', () => {
    document.getElementById('deleteProfileForm').style.display = 'none';
    document.getElementById('deleteProfileBtn').style.display = '';
    document.getElementById('deletePass').value = '';
    document.getElementById('deleteError').textContent = '';
  });
  document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
    const pass = document.getElementById('deletePass').value;
    const err = document.getElementById('deleteError');
    const btn = document.getElementById('confirmDeleteBtn');
    err.textContent = '';
    if (!pass) { err.textContent = 'Enter your passphrase to confirm.'; return; }
    const session = DataProvider.getSession();
    btn.disabled = true;
    btn.textContent = 'Deleting...';
    try {
      await DataProvider.deleteProfile(session.id, pass);
      window.location.replace((window.VM_BASE || '') + 'login/index.html');
    } catch (e) {
      err.textContent = e.message || 'Could not delete profile.';
      btn.disabled = false;
      btn.textContent = 'Delete permanently';
    }
  });

  // Statement imports and other external writes must refresh this module too.
  document.addEventListener('vm:external-change', () => { load().catch(() => {}); });

  await load();
})();
