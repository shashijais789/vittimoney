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
  const TYPED_ACCOUNT_TITLES = {
    bank: 'Add bank account', cash: 'Add cash account', credit: 'Add credit card'
  };
  const CATEGORY_LABELS = {
    food: 'Food & dining', transport: 'Transport', shopping: 'Shopping',
    bills: 'Bills & utilities', health: 'Health', entertainment: 'Entertainment',
    salary: 'Salary', other: 'Other'
  };
  const LIABILITY_TYPES = new Set(['credit', 'loan']);
  // Twenty rows fits the first screen of a phone without a pager; the filter
  // toolbar is collapsed by default so the list itself stays the focus.
  const TX_LIMIT = 20;

  let accounts = [];
  let transactions = [];
  // Goals are read-only here: the transaction form only needs their names so a
  // transaction can be marked towards one. Goals are edited on the records side.
  let goals = [];
  let editingAccountId = null;
  let typedAccountKey = null;
  let editingTxId = null;
  let txFilters = { search: '', type: 'all', category: 'all', month: 'all', accountId: 'all', showAll: false };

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

  // "13 Dec 2026" for a stored YYYY-MM-DD; anything else is shown as stored.
  function prettyDay(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!m) return String(value || '');
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
      .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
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
    const accountFilter = $('txAccountFilter');
    if (accountFilter) {
      const accountIds = accounts.map((a) => String(a.id));
      accountFilter.innerHTML = '';
      accountFilter.add(new Option('All accounts', 'all'));
      accounts.forEach((a) => accountFilter.add(new Option(a.name || 'Unnamed account', String(a.id))));
      const next = accountIds.indexOf(String(txFilters.accountId)) !== -1
        ? String(txFilters.accountId) : 'all';
      txFilters.accountId = next;
      accountFilter.value = next;
    }
  }

  function matchesTxFilters(txn) {
    if (txFilters.type !== 'all' && txn.type !== txFilters.type) return false;
    if (txFilters.category !== 'all' && String(txn.category || 'other') !== txFilters.category) return false;
    if (txFilters.month !== 'all' && String(txn.date || '').slice(0, 7) !== txFilters.month) return false;
    if (txFilters.accountId !== 'all' && String(txn.accountId || '') !== String(txFilters.accountId)) return false;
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

  function hasFilterCriteria() {
    return txFilters.search !== '' || txFilters.type !== 'all'
      || txFilters.category !== 'all' || txFilters.month !== 'all'
      || txFilters.accountId !== 'all';
  }

  function hasActiveTxFilters() {
    return hasFilterCriteria() || txFilters.showAll;
  }

  function setAccountFormVisible(show, returnFocus) {
    if (show) {
      window.VMModal.open({
        title: $('accountFormTitle').textContent,
        element: $('accountForm'),
        focus: '#accName',
        returnFocus: returnFocus,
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
    try {
      goals = await DataProvider.listGoals();
    } catch (e) {
      goals = [];
    }
    populateTxFilterOptions();
    render();
    updateRulesNudge();
    // The budget section derives its actuals from transactions; keep it in
    // sync after any add/edit/delete without coupling the two modules.
    document.dispatchEvent(new Event('vm:transactions-changed'));
  }

  // R2: surface categorisation rules once uncategorised transactions exist.
  // It is a link into the rules card, never an automatic write.
  async function updateRulesNudge() {
    const nudge = $('txRulesNudge');
    if (!nudge) return;
    try {
      const uncategorised = transactions.filter((t) => {
        const category = String(t.category || '').trim();
        return !category || category === 'other';
      }).length;
      if (!uncategorised) {
        nudge.hidden = true;
        nudge.textContent = '';
        return;
      }
      const rules = await DataProvider.listCategoryRules();
      if (Array.isArray(rules) && rules.length) {
        nudge.hidden = true;
        nudge.textContent = '';
        return;
      }
      nudge.innerHTML = uncategorised + (uncategorised === 1
        ? ' transaction is uncategorised.'
        : ' transactions are uncategorised.')
        + ' <a href="#rulesSection">Set up categorisation rules</a> to suggest categories automatically.';
      nudge.hidden = false;
    } catch (error) {
      nudge.hidden = true;
      nudge.textContent = '';
    }
  }

  // The Overview's "Record transaction" card is a shortcut, not a scroll
  // target: open the same modal used by the Records screen and leave the user
  // on Records when they close it.
  const nextHost = $('overviewNextCards');
  if (nextHost) {
    nextHost.addEventListener('click', (event) => {
      const link = event.target.closest('a[href="#transactionsSection"]');
      if (!link || link.textContent.trim() !== 'Record transaction') return;
      event.preventDefault();
      if (window.VMScreens) window.VMScreens.activate('records');
      setTxFormVisible(true, link);
    });
  }

  function render() {
    const profile = DataProvider.getSession();
    // The greeting lives in the Dashboard page head, not in the shared
    // sections, so it is absent on the Accounts and Planner pages.
    if (window.VMScreens && typeof window.VMScreens.setHeading === 'function') {
      window.VMScreens.setHeading(profile ? profile.name : 'there');
    }

    // Net worth
    let assets = 0, liabilities = 0;
    for (const a of accounts) {
      const bal = a.balance || 0;
      if (LIABILITY_TYPES.has(a.type)) liabilities += Math.abs(bal);
      else assets += bal;
    }
    const netWorthEl = document.getElementById('netWorth');
    if (netWorthEl) netWorthEl.textContent = formatMoney(assets - liabilities);
    const assetsEl = document.getElementById('totalAssets');
    if (assetsEl) assetsEl.textContent = formatMoney(assets);
    const liabilitiesEl = document.getElementById('totalLiabilities');
    if (liabilitiesEl) liabilitiesEl.textContent = formatMoney(liabilities);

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

    // W8: one-line freshness for Money. It states the latest date a record
    // actually exists for, not today's date.
    const freshness = document.getElementById('moneyFreshness');
    if (freshness) {
      const dated = transactions.map((t) => t.date).filter(Boolean).sort();
      if (!dated.length) {
        freshness.textContent = 'No records yet';
      } else {
        const latest = new Date(dated[dated.length - 1] + 'T00:00:00');
        freshness.textContent = isNaN(latest.getTime())
          ? 'Based on your records'
          : 'Based on records through ' + latest.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      }
    }

    // Accounts list
    const accList = $('accountsList');
    if (accounts.length === 0) {
      accList.innerHTML = '<p class="empty-state">No accounts yet. <button type="button" class="empty-state-action" data-add-account-cta="bank">Add one</button> to get started.</p>';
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
            <button class="row-action sm" data-view-tx-account="${escapeHtml(a.id)}" title="View transactions" aria-label="View transactions for ${label}">Transactions</button>
            <button class="row-action sm" data-edit-account="${escapeHtml(a.id)}" title="Edit" aria-label="Edit account: ${label}">Edit</button>
            <button class="danger sm" data-del-account="${escapeHtml(a.id)}" title="Delete" aria-label="Delete account: ${label}">&times;</button>
          </div>
        </div>`;
      }).join('');
      accList.querySelectorAll('[data-view-tx-account]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = String(btn.dataset.viewTxAccount);
          const account = accounts.find(a => String(a.id) === id);
          txFilters = {
            search: '', type: 'all', category: 'all', month: 'all',
            accountId: id, showAll: false
          };
          $('txSearch').value = '';
          $('txTypeFilter').value = 'all';
          $('txCategoryFilter').value = 'all';
          $('txMonthFilter').value = 'all';
          const accountFilter = $('txAccountFilter');
          if (accountFilter) accountFilter.value = id;
          renderTransactions();
          const section = $('transactionsSection');
          if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
          const list = $('txList');
          if (list) {
            list.setAttribute('aria-label', 'Transactions for ' + (account ? account.name : 'account'));
            list.focus();
          }
        });
      });
      accList.querySelectorAll('[data-edit-account]').forEach(btn => {
        btn.addEventListener('click', () => {
          const account = accounts.find(a => a.id === btn.dataset.editAccount);
          if (account) showAccountForm(account, undefined, btn);
        });
      });
      accList.querySelectorAll('[data-del-account]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = String(btn.dataset.delAccount);
          const account = accounts.find(a => String(a.id) === id);
          const name = (account && account.name) || 'this account';
          // Deleting an account also removes its transactions, so the dialog
          // asks the person to type the account name before it can be accepted.
          const ok = window.VMModal
            ? await window.VMModal.confirm({
              title: 'Delete account',
              message: 'Delete “' + name + '” and its transactions? This cannot be undone.',
              confirmLabel: 'Delete account',
              danger: true,
              requireText: { label: 'Account name', value: name }
            })
            : window.confirm('Delete "' + name + '" and its transactions? This cannot be undone.');
          if (!ok) return;
          await DataProvider.deleteAccount(id);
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
    const filterDetails = $('txFilters');
    // Active filter criteria stay visible: collapsing them would hide why the
    // list is short. "Show all" is pagination, not a filter, so it does not
    // force the panel open. The user can still collapse it deliberately.
    if (filterDetails && hasFilterCriteria()) filterDetails.open = true;

    $('txCount').textContent = matches.length
      ? 'Showing ' + shown.length + ' of ' + matches.length + ' transactions'
      : (transactions.length ? 'No transactions match these filters.' : 'No transactions yet.');
    $('txShowAll').hidden = matches.length <= TX_LIMIT;
    $('txShowAll').textContent = txFilters.showAll ? 'Show fewer' : 'Show all (' + matches.length + ')';
    $('txReset').hidden = !hasActiveTxFilters();

    if (!shown.length) {
      txList.innerHTML = '<p class="empty-state">'
        + (transactions.length
          ? 'No transactions match these filters.'
          : 'No transactions yet. <button type="button" class="empty-state-action" data-add-tx>Add your first transaction</button>.')
        + '</p>';
      return;
    }

    txList.innerHTML = shown.map(t => {
      const acc = accounts.find(a => a.id === t.accountId);
      const cls = t.type === 'income' ? 'positive' : 'negative';
      const sign = t.type === 'income' ? '+' : '−';
      const categoryLabel = prettyCategory(t.category);
      const shownDate = prettyDay(t.date);
      const label = escapeHtml(categoryLabel) + ' on ' + escapeHtml(shownDate || 'unknown date');
      // A note that only repeats the category ("Salary / Salary") is noise.
      const note = String(t.note || '').trim().toLowerCase() === categoryLabel.toLowerCase() ? '' : (t.note || '');
      const linkedGoal = t.goalId ? goals.find(g => g.id === t.goalId) : null;
      return `<div class="tx-row">
        <div class="tx-info">
          <span class="tx-cat">${escapeHtml(categoryLabel)}</span>
          <span class="tx-note">${escapeHtml(note)}</span>
          <span class="tx-meta">${escapeHtml(acc ? acc.name : '')} · <time datetime="${escapeHtml(t.date || '')}">${escapeHtml(shownDate)}</time></span>
          ${linkedGoal ? '<span class="tx-goal">→ ' + escapeHtml(linkedGoal.name || 'Goal') + '</span>' : ''}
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
        const ok = window.VMModal
          ? await window.VMModal.confirm({ title: 'Delete transaction', message: 'Delete this transaction?', confirmLabel: 'Delete', danger: true })
          : window.confirm('Delete this transaction?');
        if (!ok) return;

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
  function showAccountForm(account, typeKey, trigger) {
    editingAccountId = account ? account.id : null;
    typedAccountKey = !account && Object.prototype.hasOwnProperty.call(TYPED_ACCOUNT_TITLES, typeKey) ? typeKey : null;
    $('accountFormTitle').textContent = account
      ? 'Edit account'
      : (typedAccountKey ? TYPED_ACCOUNT_TITLES[typedAccountKey] : 'New account');
    $('saveAccountBtn').textContent = account ? 'Save changes' : 'Save';
    $('accName').value = account ? (account.name || '') : '';
    const currentType = typedAccountKey
      ? typedAccountKey
      : (account && FORM_ACCOUNT_TYPES.has(account.type) ? account.type : 'bank');
    if (account && FORM_ACCOUNT_TYPES.has(account.type)) {
      ensureOption($('accType'), account.type, ACCOUNT_TYPES[account.type]);
    }
    $('accType').value = currentType;
    $('accBalance').value = account ? (account.balance || 0) : '';
    $('accountError').textContent = account && !FORM_ACCOUNT_TYPES.has(account.type)
      ? 'This older account type is no longer available. Choose a current type to save it.'
      : '';

    let returnFocus = null;
    if (typedAccountKey) {
      const key = typedAccountKey;
      returnFocus = function () {
        const add = Array.from(document.querySelectorAll('[data-add-account]'))
          .find((el) => el.dataset.addAccount === key);
        return add || $('addAccountBtn');
      };
    } else if (account && editingAccountId) {
      const id = editingAccountId;
      returnFocus = function () {
        const edit = Array.from(document.querySelectorAll('[data-edit-account]'))
          .find((el) => el.dataset.editAccount === id);
        return edit || $('addAccountBtn');
      };
    } else {
      returnFocus = (trigger && trigger.nodeType === 1) ? trigger : $('addAccountBtn');
    }
    setAccountFormVisible(true, returnFocus);
  }

  function hideAccountForm() {
    editingAccountId = null;
    typedAccountKey = null;
    $('accountFormTitle').textContent = 'New account';
    $('saveAccountBtn').textContent = 'Save';
    $('accName').value = '';
    $('accType').value = 'bank';
    $('accBalance').value = '';
    $('accountError').textContent = '';
    setAccountFormVisible(false);
  }

  document.addEventListener('click', (event) => {
    const add = event.target.closest && event.target.closest('[data-add-account]');
    if (!add) return;
    const key = add.dataset.addAccount;
    if (Object.prototype.hasOwnProperty.call(TYPED_ACCOUNT_TITLES, key)) showAccountForm(null, key, add);
  });
  document.addEventListener('click', (event) => {
    const add = event.target.closest && event.target.closest('[data-add-account-cta]');
    if (!add) return;
    const key = add.dataset.addAccountCta;
    if (Object.prototype.hasOwnProperty.call(TYPED_ACCOUNT_TITLES, key)) showAccountForm(null, key, add);
  });
  $('addAccountBtn').addEventListener('click', function () { showAccountForm(null, undefined, $('addAccountBtn')); });
  $('addAccountPencil').addEventListener('click', function () { showAccountForm(null, undefined, $('addAccountPencil')); });
  const editNetWorthPencil = $('editNetWorthPencil');
  if (editNetWorthPencil) editNetWorthPencil.addEventListener('click', function () { showAccountForm(null, undefined, editNetWorthPencil); });
  $('cancelAccountBtn').addEventListener('click', hideAccountForm);
  $('accType').addEventListener('change', function () {
    if (!typedAccountKey) return;
    const title = TYPED_ACCOUNT_TITLES[$('accType').value];
    if (!title) return;
    $('accountFormTitle').textContent = title;
    const modalTitle = $('vmModalTitle');
    if (modalTitle) modalTitle.textContent = title;
  });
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
      const scrollYBeforeSave = window.scrollY;
      await DataProvider.saveAccount(record);
      await load();
      hideAccountForm();
      // Re-rendering the list can trigger browser scroll anchoring after the
      // modal has restored focus; pin the pre-save position for this screen.
      window.requestAnimationFrame(() => window.scrollTo(0, scrollYBeforeSave));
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
    populateGoalSelect();
    if (tx) {
      $('txAccount').value = tx.accountId;
      if (!$('txAccount').value) $('txError').textContent = 'The account for this transaction is no longer available.';
      $('txGoal').value = tx.goalId && goals.some(g => g.id === tx.goalId) ? tx.goalId : '';
    } else if (accounts.length) {
      $('txAccount').value = $('txAccount').options[0].value;
      $('txGoal').value = '';
    }
    $('txDate').value = tx ? (tx.date || '') : todayString();
    if (tx) ensureOption($('txCategory'), tx.category, prettyCategory(tx.category));
    $('txCategory').value = tx ? (tx.category || 'other') : 'food';
    $('txNote').value = tx ? (tx.note || '') : '';
    setTxFormVisible(true);
  }

  // Optional encrypted link to one of the person's goals. The select never
  // creates a goal and keeps "None" when a stored link points at a goal that
  // has since been deleted.
  function populateGoalSelect() {
    const select = $('txGoal');
    if (!select) return;
    const current = select.value;
    select.innerHTML = '<option value="">None</option>' + goals.map((g) => (
      '<option value="' + escapeHtml(g.id) + '">' + escapeHtml(g.name || 'Goal') + '</option>'
    )).join('');
    select.value = goals.some((g) => g.id === current) ? current : '';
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
    if ($('txGoal')) $('txGoal').value = '';
    $('txError').textContent = '';
    setTxFormVisible(false);
  }

  $('txSearch').addEventListener('input', (event) => {
    txFilters.search = event.target.value;
    txFilters.showAll = false;
    renderTransactions();
  });
  [['txTypeFilter', 'type'], ['txCategoryFilter', 'category'], ['txMonthFilter', 'month'], ['txAccountFilter', 'accountId']]
    .forEach(([id, key]) => {
      $(id).addEventListener('change', (event) => {
        txFilters[key] = event.target.value;
        txFilters.showAll = false;
        renderTransactions();
      });
    });
  $('txReset').addEventListener('click', () => {
    txFilters = { search: '', type: 'all', category: 'all', month: 'all', accountId: 'all', showAll: false };
    $('txSearch').value = '';
    $('txTypeFilter').value = 'all';
    $('txCategoryFilter').value = 'all';
    $('txMonthFilter').value = 'all';
    const accountFilter = $('txAccountFilter');
    if (accountFilter) accountFilter.value = 'all';
    renderTransactions();
  });
  $('txShowAll').addEventListener('click', () => {
    txFilters.showAll = !txFilters.showAll;
    renderTransactions();
  });

  $('addTxBtn').addEventListener('click', () => requestTxForm(null));
  $('addTxPencil').addEventListener('click', () => requestTxForm(null));
  $('editInsightsPencil').addEventListener('click', () => requestTxForm(null));
  const addTxEmptyLink = $('addTxEmptyLink');
  if (addTxEmptyLink) addTxEmptyLink.addEventListener('click', (e) => { e.preventDefault(); requestTxForm(null); });
  document.addEventListener('click', (event) => {
    const add = event.target.closest && event.target.closest('[data-add-tx]');
    if (add) requestTxForm(null);
  });
  $('cancelTxBtn').addEventListener('click', hideTxForm);
  $('txForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const type = $('txType').value;
    const amount = Number($('txAmount').value);
    const accountId = $('txAccount').value;
    const date = $('txDate').value;
    const category = $('txCategory').value;
    const note = $('txNote').value.trim();
    const goalId = $('txGoal') ? $('txGoal').value : '';
    const err = $('txError');
    err.textContent = '';
    if (!Number.isFinite(amount) || amount <= 0) { err.textContent = 'Please enter an amount greater than zero.'; $('txAmount').focus(); return; }
    if (!accountId || !accounts.some(a => a.id === accountId)) { err.textContent = 'Add an account first, then record the transaction against it.'; return; }
    if (!date) { err.textContent = 'Please choose a date.'; $('txDate').focus(); return; }
    const editing = editingTxId ? transactions.find(t => t.id === editingTxId) : null;
    if (editingTxId && !editing) { err.textContent = 'This transaction is no longer available.'; return; }

    const record = Object.assign({}, editing || {}, { type, amount, accountId, date, category, note });
    // Only a goal that still exists is stored; clearing the select removes the
    // link from the encrypted record instead of leaving a dangling id.
    if (goalId && goals.some((g) => g.id === goalId)) record.goalId = goalId;
    else delete record.goalId;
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

  // One export action: an encrypted backup made with the unlocked profile
  // key. There is no plaintext export option to choose from.
  document.getElementById('exportBtn').addEventListener('click', async () => {
    downloadJson(
      await DataProvider.exportEncryptedBackup(),
      'vittimoney-backup-' + fileDate + '.json'
    );
    // Remember when a backup was last downloaded (encrypted, on this device)
    // so the Overview reminder can rest for 30 days instead of nagging forever.
    try {
      const existing = (await DataProvider.listSnapshots({ kind: 'backup' }))[0];
      await DataProvider.saveSnapshot(Object.assign({}, existing || {}, {
        kind: 'backup', exportedAt: new Date().toISOString()
      }));
      document.dispatchEvent(new Event('vm:backup-recorded'));
    } catch (e) { /* the download itself already succeeded */ }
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

  // Statement imports and other external writes must refresh this module too.
  document.addEventListener('vm:external-change', () => { load().catch(() => {}); });

  await load();

  // Deep links from the "What do you want to add?" page open the real form on
  // the screen that owns it. The hash is consumed so a refresh or Back does
  // not reopen the dialog.
  function openAddFromHash() {
    const hash = String(window.location.hash || '');
    if (hash !== '#addTransaction' && hash !== '#addGoal') return;
    try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) { /* file:// */ }
    if (hash === '#addTransaction') {
      if (window.VMScreens) window.VMScreens.activate('records');
      requestTxForm(null);
      return;
    }
    if (window.VMScreens) window.VMScreens.activate('planning');
    requestAnimationFrame(() => {
      const goalBtn = $('addGoalBtn');
      if (goalBtn) goalBtn.click();
    });
  }
  window.addEventListener('hashchange', openAddFromHash);
  openAddFromHash();
})();
