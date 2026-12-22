// quick-add.js — global Quick add for signed-in pages.
// Type one line ("250 swiggy", "+85000 salary") or paste bank / UPI SMS; both
// are parsed on this device by VMQuickParse and saved through VMTxWriter.
// Pasted message text is never stored: only the amount, date, merchant,
// category and account of each reviewed row are saved, encrypted.
// Entry points: nav "+" button, the "n" key, Ctrl/Cmd+K, #quick-add and any
// [data-quick-add] element. Exposes window.VMQuickAdd.

(function () {
  'use strict';

  if (!window.VMQuickParse || !window.VMTxWriter || !window.VMModal) return;

  const Q = window.VMQuickParse;
  const CATEGORIES = [
    ['salary', 'Salary'], ['food', 'Food & dining'], ['transport', 'Transport'],
    ['shopping', 'Shopping'], ['bills', 'Bills & utilities'], ['health', 'Health'],
    ['entertainment', 'Entertainment'], ['other', 'Other']
  ];
  const CATEGORY_LABEL = new Map(CATEGORIES);
  const SKIP_REASON = {
    otp: 'looks like an OTP or security code',
    pending: 'is a reminder, request or failed payment, not a completed transaction',
    balance: 'only reports a balance',
    'no-transaction': 'has no debit or credit amount'
  };
  const SKIP_COUNT = {
    otp: 'OTP or security',
    pending: 'reminder or request',
    balance: 'balance-only',
    'no-transaction': 'non-transaction'
  };

  let root = null;
  let ctx = null;
  let smsDrafts = [];
  let touched = new Set();
  let opener = null;
  let lastTyped = [];
  let lastSms = [];

  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function money(n) {
    return window.VittiCurrency ? window.VittiCurrency.formatINR(n) : '₹' + Number(n).toLocaleString('en-IN');
  }

  function today() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function prettyDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '';
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return Number(m[3]) + ' ' + names[Number(m[2]) - 1] + (m[1] === today().slice(0, 4) ? '' : ' ' + m[1]);
  }

  async function loadContext() {
    const accounts = await DataProvider.listAccounts();
    accounts.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const transactions = await DataProvider.listTransactions();
    let rules = [];
    try { rules = await DataProvider.listCategoryRules(); } catch (e) { rules = []; }
    // The last-used account is derived from records in memory; nothing new
    // is stored to remember it.
    let lastAccountId = '';
    let latest = '';
    transactions.forEach((t) => {
      const stamp = String(t.updatedAt || t.createdAt || t.date || '');
      if (stamp >= latest && accounts.some((a) => a.id === t.accountId)) { latest = stamp; lastAccountId = t.accountId; }
    });
    ctx = {
      today: today(),
      accounts: accounts.map((a) => ({ id: a.id, name: a.name || '', type: a.type || '' })),
      lastAccountId,
      rules,
      historyIndex: Q.indexHistory(transactions),
      transactions
    };
  }

  function categoryOptions(selected) {
    return CATEGORIES.map(([key, label]) => (
      `<option value="${key}"${key === selected ? ' selected' : ''}>${esc(label)}</option>`
    )).join('');
  }

  function accountOptions(selected) {
    return ctx.accounts.map((a) => (
      `<option value="${esc(a.id)}"${a.id === selected ? ' selected' : ''}>${esc(a.name)}</option>`
    )).join('');
  }

  function build() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'quickAdd';
    root.className = 'quick-add';
    root.hidden = true;
    root.innerHTML = `
      <div class="qa-tabs" role="tablist" aria-label="Quick add method">
        <button type="button" role="tab" id="qaTabType" aria-controls="qaPanelType" aria-selected="true">Type it</button>
        <button type="button" role="tab" id="qaTabSms" aria-controls="qaPanelSms" aria-selected="false" tabindex="-1">Paste SMS</button>
      </div>
      <div class="qa-empty" id="qaNoAccounts" hidden>
        <p>Add an account first — every transaction moves an account balance.</p>
        <a class="calc-btn inline" id="qaAddAccount" href="#">Add an account</a>
      </div>
      <form id="qaPanelType" role="tabpanel" aria-labelledby="qaTabType" class="qa-panel" novalidate>
        <div class="form-group">
          <label for="qaLine">What did you spend or receive?</label>
          <input type="text" id="qaLine" autocomplete="off" spellcheck="false" aria-describedby="qaLineHint"
            placeholder="250 swiggy · +85000 salary · 1.2k petrol yesterday">
          <p class="opt-label" id="qaLineHint">Amount first or anywhere. Add “+” or a word like salary for income, a date like “yesterday” or “12 dec”, or an account name.</p>
        </div>
        <div class="qa-repeats" id="qaRepeats" hidden>
          <p class="section-label" id="qaRepeatsLabel">Repeat a recent one</p>
          <div class="qa-chip-row" role="group" aria-labelledby="qaRepeatsLabel"></div>
        </div>
        <fieldset class="qa-fields">
          <legend class="section-label">Check before saving</legend>
          <div class="form-fields cols-2">
            <div class="form-group">
              <label for="qaType">Type</label>
              <select id="qaType"><option value="expense">Expense</option><option value="income">Income</option></select>
            </div>
            <div class="form-group input-suffix" data-suffix="&#8377;">
              <label for="qaAmount">Amount</label>
              <input type="number" id="qaAmount" step="0.01" min="0" inputmode="decimal">
            </div>
            <div class="form-group">
              <label for="qaCategory">Category</label>
              <select id="qaCategory">${categoryOptions('other')}</select>
            </div>
            <div class="form-group">
              <label for="qaAccount">Account</label>
              <select id="qaAccount"></select>
            </div>
            <div class="form-group">
              <label for="qaDate">Date</label>
              <input type="date" id="qaDate">
            </div>
            <div class="form-group">
              <label for="qaNote">Note <span class="opt-label">(optional)</span></label>
              <input type="text" id="qaNote" maxlength="500" autocomplete="off">
            </div>
          </div>
        </fieldset>
        <div class="error" id="qaError" role="alert"></div>
        <div class="qa-actions">
          <button type="submit" class="calc-btn" id="qaSave">Save</button>
          <p class="qa-status" id="qaStatus" role="status" aria-live="polite"></p>
          <button type="button" class="qa-undo" id="qaUndo" hidden>Undo</button>
        </div>
      </form>
      <div id="qaPanelSms" role="tabpanel" aria-labelledby="qaTabSms" class="qa-panel" hidden>
        <div class="form-group">
          <label for="qaSms">Paste one or more bank, card or UPI messages</label>
          <textarea id="qaSms" rows="5" spellcheck="false" aria-describedby="qaSmsHint"
            placeholder="Rs.250.00 debited from a/c **1234 on 12-12-26 to VPA swiggy@icici…"></textarea>
          <p class="opt-label" id="qaSmsHint">Read on this device only. The message text is never saved — only the amount, date, merchant, category and account of the rows you tick. OTPs and reminders are skipped.</p>
        </div>
        <div class="qa-sms-buttons">
          <button type="button" class="outline" id="qaSmsRead">Read messages</button>
          <input type="file" id="qaSmsFile" class="visually-hidden" accept=".xml,text/xml,application/xml" aria-describedby="qaSmsFileHint">
          <label class="qa-file outline" for="qaSmsFile">Or open an SMS backup (.xml)</label>
        </div>
        <p class="opt-label" id="qaSmsFileHint">An export from an Android SMS backup app. Read on this device; the file is not uploaded or kept.</p>
        <div id="qaSmsResult" class="qa-sms-result" aria-live="polite"></div>
        <div class="error" id="qaSmsError" role="alert"></div>
        <div class="qa-actions" id="qaSmsActions" hidden>
          <button type="button" class="calc-btn" id="qaSmsSave">Add transactions</button>
        </div>
        <button type="button" class="qa-undo" id="qaSmsUndo" hidden>Undo</button>
      </div>
    `;
    document.body.appendChild(root);

    $('qaTabType').addEventListener('click', () => selectTab('type'));
    $('qaTabSms').addEventListener('click', () => selectTab('sms'));
    root.querySelector('.qa-tabs').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const next = document.activeElement === $('qaTabType') ? 'sms' : 'type';
      selectTab(next);
      $(next === 'sms' ? 'qaTabSms' : 'qaTabType').focus();
    });
    $('qaLine').addEventListener('input', () => { touched = new Set(); applyParse(); });
    $('qaSmsRead').addEventListener('click', () => { lastSms = []; $('qaSmsUndo').hidden = true; });
    ['qaType', 'qaAmount', 'qaCategory', 'qaAccount', 'qaDate', 'qaNote'].forEach((id) => {
      $(id).addEventListener('input', () => touched.add(id));
      $(id).addEventListener('change', () => touched.add(id));
    });
    $('qaPanelType').addEventListener('submit', (e) => { e.preventDefault(); saveTyped(); });
    $('qaSmsRead').addEventListener('click', readSms);
    $('qaSmsFile').addEventListener('change', () => {
      const input = $('qaSmsFile');
      const file = input.files && input.files[0];
      lastSms = []; $('qaSmsUndo').hidden = true;
      readBackup(file).finally(() => { input.value = ''; });
    });
    $('qaSmsSave').addEventListener('click', saveSms);
    $('qaUndo').addEventListener('click', () => undoLast('type'));
    $('qaSmsUndo').addEventListener('click', () => undoLast('sms'));
    $('qaAddAccount').addEventListener('click', (e) => {
      e.preventDefault();
      window.VMModal.close();
      const base = window.VM_BASE || '';
      window.location.href = base + 'dashboard/add/index.html?type=bank';
    });
  }

  async function undoLast(which) {
    const sms = which === 'sms';
    const records = sms ? lastSms : lastTyped;
    const btn = $(sms ? 'qaSmsUndo' : 'qaUndo');
    if (!records.length) return;
    btn.disabled = true;
    try {
      const r = await window.VMTxWriter.undo(records);
      if (sms) lastSms = []; else lastTyped = [];
      btn.hidden = true;
      await loadContext();
      renderRepeats();
      const msg = r.failed
        ? 'Undid ' + r.removed + '; ' + r.failed + ' could not be removed — check Transactions.'
        : (r.removed === 1 ? 'Removed that transaction and restored the balance.' : 'Removed ' + r.removed + ' transactions and restored balances.');
      if (sms) $('qaSmsResult').innerHTML = '<p class="qa-sms-summary">' + esc(msg) + '</p>';
      else $('qaStatus').textContent = msg;
      $(sms ? 'qaSms' : 'qaLine').focus();
    } finally {
      btn.disabled = false;
    }
  }

  function selectTab(which) {
    const sms = which === 'sms';
    $('qaTabType').setAttribute('aria-selected', String(!sms));
    $('qaTabSms').setAttribute('aria-selected', String(sms));
    $('qaTabType').tabIndex = sms ? -1 : 0;
    $('qaTabSms').tabIndex = sms ? 0 : -1;
    $('qaPanelType').hidden = sms;
    $('qaPanelSms').hidden = !sms;
  }

  function setField(id, value) {
    if (touched.has(id)) return;
    $(id).value = value == null ? '' : value;
  }

  function applyParse() {
    const text = $('qaLine').value;
    $('qaError').textContent = '';
    if (!text.trim()) return;
    const r = Q.parseLine(text, ctx);
    const d = r.draft;
    if (!d) return;
    setField('qaType', d.type);
    setField('qaAmount', d.amount > 0 ? d.amount : '');
    setField('qaCategory', d.category);
    if (d.accountId) setField('qaAccount', d.accountId);
    setField('qaDate', d.date);
    setField('qaNote', d.note);
  }

  function resetTyped() {
    touched = new Set();
    $('qaLine').value = '';
    $('qaType').value = 'expense';
    $('qaAmount').value = '';
    $('qaCategory').value = 'other';
    $('qaAccount').value = ctx.lastAccountId || (ctx.accounts[0] && ctx.accounts[0].id) || '';
    $('qaDate').value = ctx.today;
    $('qaNote').value = '';
    $('qaError').textContent = '';
  }

  function renderRepeats() {
    const items = Q.repeats(ctx.transactions, ctx.today, 5);
    const box = $('qaRepeats');
    const row = box.querySelector('.qa-chip-row');
    row.innerHTML = '';
    box.hidden = !items.length;
    items.forEach((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'qa-chip';
      b.textContent = item.note + ' · ' + (item.type === 'income' ? '+' : '') + money(item.amount);
      b.setAttribute('aria-label', 'Fill in ' + item.note + ', ' + money(item.amount) + ', ' + (CATEGORY_LABEL.get(item.category) || 'Other'));
      b.addEventListener('click', () => {
        touched = new Set();
        $('qaLine').value = '';
        $('qaType').value = item.type;
        $('qaAmount').value = item.amount;
        $('qaCategory').value = CATEGORY_LABEL.has(item.category) ? item.category : 'other';
        if (ctx.accounts.some((a) => a.id === item.accountId)) $('qaAccount').value = item.accountId;
        $('qaDate').value = ctx.today;
        $('qaNote').value = item.note;
        ['qaType', 'qaAmount', 'qaCategory', 'qaAccount', 'qaDate', 'qaNote'].forEach((id) => touched.add(id));
        $('qaAmount').focus();
        $('qaAmount').select();
      });
      row.appendChild(b);
    });
  }

  async function saveTyped() {
    const err = $('qaError');
    err.textContent = '';
    const draft = {
      type: $('qaType').value,
      amount: Number($('qaAmount').value),
      category: $('qaCategory').value,
      accountId: $('qaAccount').value,
      date: $('qaDate').value,
      note: $('qaNote').value
    };
    if (!(draft.amount > 0)) {
      err.textContent = $('qaLine').value.trim()
        ? 'Add an amount, for example “250 swiggy”.'
        : 'Type what you spent, for example “250 swiggy”.';
      $(($('qaLine').value.trim() && !touched.size) ? 'qaLine' : 'qaAmount').focus();
      return;
    }
    const btn = $('qaSave');
    btn.disabled = true;
    try {
      const result = await window.VMTxWriter.recordMany([draft]);
      if (!result.saved) throw new Error((result.failed[0] && result.failed[0].error) || 'Could not save.');
      $('qaStatus').textContent = 'Saved ' + (draft.type === 'income' ? '+' : '') + money(draft.amount)
        + ' · ' + (CATEGORY_LABEL.get(draft.category) || 'Other') + '. Add another, or press Esc to close.';
      lastTyped = result.records;
      $('qaUndo').hidden = false;
      $('qaUndo').setAttribute('aria-label', 'Undo saving ' + money(draft.amount));
      await loadContext();
      ctx.lastAccountId = draft.accountId;
      renderRepeats();
      resetTyped();
      $('qaLine').focus();
    } catch (e) {
      err.textContent = e.message || 'Could not save.';
    } finally {
      btn.disabled = false;
    }
  }

  function readSms() {
    const text = $('qaSms').value;
    const out = $('qaSmsResult');
    $('qaSmsError').textContent = '';
    if (!text.trim()) {
      $('qaSmsError').textContent = 'Paste at least one message first.';
      $('qaSms').focus();
      return;
    }
    const parsed = Q.parseSms(text, ctx);
    const skipped = parsed.skipped.map((s) => (
      `<li>Message ${s.index} skipped: it ${esc(SKIP_REASON[s.reason] || 'could not be read')}.</li>`
    )).join('');
    renderSms(parsed.drafts, skipped, 'No completed transactions found in what you pasted.');
    // The pasted text has been read; clear it so it is not kept on screen.
    $('qaSms').value = '';
  }

  // A phone SMS backup (the common <sms body=".." date="ms" type="1"/> XML).
  // Only received messages are read; the file content is dropped afterwards.
  const MAX_BACKUP_BYTES = 25 * 1024 * 1024;
  function localDay(ms) {
    const d = new Date(Number(ms));
    if (!Number.isFinite(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  async function readBackup(file) {
    $('qaSmsError').textContent = '';
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      $('qaSmsError').textContent = 'That file is larger than 25 MB. Export a shorter date range and try again.';
      return;
    }
    let messages = [];
    try {
      const xml = new DOMParser().parseFromString(await file.text(), 'application/xml');
      if (xml.getElementsByTagName('parsererror').length) throw new Error('bad xml');
      messages = Array.from(xml.getElementsByTagName('sms'))
        .filter((node) => (node.getAttribute('type') || '1') === '1')
        .map((node) => ({ text: node.getAttribute('body') || '', date: localDay(node.getAttribute('date')) }));
    } catch (e) {
      $('qaSmsError').textContent = 'That file could not be read as an SMS backup. Choose the .xml file your backup app exported.';
      return;
    }
    const parsed = Q.parseMessages(messages, ctx);
    const counts = Object.keys(parsed.skippedByReason);
    const skipped = counts.length
      ? '<li>' + esc(counts.map((r) => parsed.skippedByReason[r] + ' ' + (SKIP_COUNT[r] || 'other')).join(', ')) + ' skipped.</li>'
      : '';
    renderSms(parsed.drafts, skipped,
      parsed.considered ? 'No completed bank or UPI transactions found in ' + parsed.considered + ' messages.' : 'That backup has no received messages.',
      parsed.truncated ? 'Only the first 5,000 messages were read.' : '');
  }

  function renderSms(drafts, skipped, emptyText, extraNote) {
    const out = $('qaSmsResult');
    smsDrafts = Q.markDuplicates(drafts, ctx.transactions);
    const rows = smsDrafts.map((d, i) => {
      const dupNote = d.duplicate === 'existing'
        ? '<span class="qa-flag">Already recorded?</span>'
        : (d.duplicate === 'batch' ? '<span class="qa-flag">Pasted twice?</span>' : '');
      const acctNote = d.accountGuessed ? '<span class="qa-flag qa-flag-soft">Check account</span>' : '';
      const sign = d.type === 'income' ? '+' : '−';
      return `<li class="qa-sms-row${d.duplicate ? ' is-dup' : ''}">
          <input type="checkbox" id="qaSmsPick${i}" data-index="${i}"${d.duplicate ? '' : ' checked'}>
          <label for="qaSmsPick${i}" class="qa-sms-main">
            <span class="qa-sms-amount ${d.type === 'income' ? 'positive' : 'negative'}">${sign}${esc(money(d.amount))}</span>
            <span class="qa-sms-note">${esc(d.note)}</span>
            <span class="qa-sms-date">${esc(prettyDate(d.date))}</span>
            ${dupNote}${acctNote}
          </label>
          <span class="qa-sms-edit">
            <label class="visually-hidden" for="qaSmsCat${i}">Category for row ${i + 1}</label>
            <select id="qaSmsCat${i}" data-field="category" data-index="${i}">${categoryOptions(d.category)}</select>
            <label class="visually-hidden" for="qaSmsAcct${i}">Account for row ${i + 1}</label>
            <select id="qaSmsAcct${i}" data-field="accountId" data-index="${i}">${accountOptions(d.accountId)}</select>
          </span>
        </li>`;
    }).join('');
    const summary = (smsDrafts.length
      ? `Found ${smsDrafts.length} transaction${smsDrafts.length === 1 ? '' : 's'}. Untick any you do not want.`
      : emptyText) + (extraNote ? ' ' + extraNote : '');
    out.innerHTML = `<p class="qa-sms-summary">${esc(summary)}</p>`
      + (rows ? `<ul class="qa-sms-list">${rows}</ul>` : '')
      + (skipped ? `<ul class="qa-sms-skipped">${skipped}</ul>` : '');
    out.querySelectorAll('select[data-field]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const d = smsDrafts[Number(sel.dataset.index)];
        if (d) d[sel.dataset.field] = sel.value;
      });
    });
    out.querySelectorAll('input[type="checkbox"]').forEach((box) => box.addEventListener('change', updateSmsButton));
    updateSmsButton();
  }

  function pickedDrafts() {
    if (!root) return [];
    return Array.from(root.querySelectorAll('.qa-sms-list input[type="checkbox"]:checked'))
      .map((box) => smsDrafts[Number(box.dataset.index)]).filter(Boolean);
  }

  function updateSmsButton() {
    const n = pickedDrafts().length;
    $('qaSmsActions').hidden = !smsDrafts.length;
    $('qaSmsSave').disabled = n === 0;
    $('qaSmsSave').textContent = n === 1 ? 'Add 1 transaction' : 'Add ' + n + ' transactions';
  }

  async function saveSms() {
    const picks = pickedDrafts();
    if (!picks.length) return;
    const btn = $('qaSmsSave');
    btn.disabled = true;
    try {
      const result = await window.VMTxWriter.recordMany(picks.map((d) => ({
        type: d.type, amount: d.amount, category: d.category, accountId: d.accountId, date: d.date, note: d.note
      })));
      await loadContext();
      smsDrafts = [];
      const failed = result.failed.length
        ? ' ' + result.failed.length + ' could not be saved: ' + esc(result.failed[0].error)
        : '';
      $('qaSmsResult').innerHTML = `<p class="qa-sms-summary">Added ${result.saved} transaction${result.saved === 1 ? '' : 's'}.${failed}</p>`;
      $('qaSmsActions').hidden = true;
      lastSms = result.records;
      $('qaSmsUndo').hidden = !lastSms.length;
      $('qaSms').focus();
    } catch (e) {
      $('qaSmsError').textContent = e.message || 'Could not save.';
      btn.disabled = false;
    }
  }

  async function open(options) {
    const opts = options || {};
    build();
    opener = opts.returnFocus || document.activeElement;
    try {
      await loadContext();
    } catch (e) {
      return;
    }
    const none = !ctx.accounts.length;
    $('qaNoAccounts').hidden = !none;
    root.querySelector('.qa-tabs').hidden = none;
    $('qaAccount').innerHTML = accountOptions('');
    selectTab(opts.tab === 'sms' ? 'sms' : 'type');
    if (none) { $('qaPanelType').hidden = true; $('qaPanelSms').hidden = true; }
    resetTyped();
    renderRepeats();
    $('qaStatus').textContent = '';
    lastTyped = []; lastSms = [];
    $('qaUndo').hidden = true;
    $('qaSmsUndo').hidden = true;
    $('qaSmsResult').innerHTML = '';
    $('qaSmsActions').hidden = true;
    smsDrafts = [];
    window.VMModal.open({
      element: root,
      title: 'Quick add',
      focus: none ? '#qaAddAccount' : (opts.tab === 'sms' ? '#qaSms' : '#qaLine'),
      returnFocus: () => (opener && document.contains(opener) ? opener : null),
      onClose: () => {
        // Nothing pasted or typed outlives the dialog.
        $('qaSms').value = '';
        $('qaSmsResult').innerHTML = '';
        smsDrafts = [];
        if (window.location.hash === '#quick-add') {
          history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }
    });
  }

  // Ask the service worker for text shared into the installed app. It is
  // handed over once, in memory, and never written anywhere.
  function claimShare(token) {
    const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!token || !sw || typeof MessageChannel === 'undefined') return Promise.resolve('');
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(''), 3000);
      channel.port1.onmessage = (event) => {
        clearTimeout(timer);
        resolve(event.data && typeof event.data.text === 'string' ? event.data.text : '');
      };
      sw.postMessage({ type: 'vm-claim-share', token }, [channel.port2]);
    });
  }

  function typingTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  }

  function injectButton() {
    if (document.getElementById('vmQuickAddBtn')) return;
    const controls = document.querySelector('nav .nav-controls');
    if (!controls) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'vmQuickAddBtn';
    btn.className = 'nav-quick-add';
    btn.setAttribute('aria-label', 'Quick add a transaction');
    btn.setAttribute('aria-keyshortcuts', 'n');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.title = 'Quick add (N)';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke-linecap="round"/></svg>';
    btn.addEventListener('click', () => open({ returnFocus: btn }));
    controls.insertBefore(btn, controls.firstChild);
    // Phones get a thumb-reach floating button instead of a nav slot; CSS
    // shows exactly one of the two.
    const fab = btn.cloneNode(true);
    fab.id = 'vmQuickAddFab';
    fab.className = 'qa-fab';
    fab.removeAttribute('title');
    fab.addEventListener('click', () => open({ returnFocus: fab }));
    document.body.appendChild(fab);
  }

  function visibleTrigger() {
    const fab = document.getElementById('vmQuickAddFab');
    if (fab && fab.offsetParent !== null) return fab;
    return document.getElementById('vmQuickAddBtn');
  }

  function bind() {
    injectButton();
    document.addEventListener('keydown', (e) => {
      if (window.VMModal.isOpen()) return;
      const k = (e.key || '').toLowerCase();
      const combo = k === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
      const plain = k === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !typingTarget(e.target);
      if (!combo && !plain) return;
      e.preventDefault();
      open({ returnFocus: visibleTrigger() });
    });
    document.addEventListener('click', (e) => {
      const trigger = e.target.closest && e.target.closest('[data-quick-add]');
      if (!trigger) return;
      e.preventDefault();
      open({ returnFocus: trigger, tab: trigger.getAttribute('data-quick-add') });
    });
    const fromHash = () => {
      const share = /^#quick-add-share(?:=([0-9a-f]{32}))?$/.exec(window.location.hash);
      if (share) {
        // Drop the token from the address bar and history right away. After
        // a login detour the token waits in this tab's sessionStorage.
        history.replaceState(null, '', window.location.pathname + window.location.search);
        let token = share[1] || '';
        try {
          if (!token) token = sessionStorage.getItem('vm_share_token') || '';
          sessionStorage.removeItem('vm_share_token');
        } catch (e) { /* file:// */ }
        claimShare(token).then((text) => {
          open({ tab: 'sms' }).then(() => {
            if (!text) {
              $('qaSmsError').textContent = 'The shared text expired or could not be read. Share it again, or paste it here.';
              return;
            }
            $('qaSms').value = text;
            readSms();
          });
        });
        return;
      }
      if (window.location.hash === '#quick-add' && !window.VMModal.isOpen()) open({});
    };
    window.addEventListener('hashchange', fromHash);
    fromHash();
  }

  window.VMQuickAdd = Object.freeze({ open });

  Promise.resolve(window.AppReady).then((ready) => {
    if (ready !== true || !DataProvider.isLoggedIn()) return;
    bind();
  }).catch(() => {});
})();
