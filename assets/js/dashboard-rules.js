// dashboard-rules.js — manager for local categorisation rules. The shared pure
// engine normalises and sorts rules; this module only reads and writes through
// DataProvider. Nothing is written except an explicit Save, toggle or Delete,
// and no exception text is ever shown to the user.

(function () {
  'use strict';

  const PATTERN_ERROR = 'Enter statement text of 1 to 80 characters.';
  const CATEGORY_ERROR = 'Choose a category.';
  const PRIORITY_ERROR = 'Priority must be a whole number from 0 to 100.';
  const SAVE_ERROR = 'Rule could not be saved.';
  const DELETE_CONFIRM = 'Delete this categorisation rule?';
  const EMPTY = 'No rules yet. Add a rule to suggest categories from statement text.';
  const TYPE_LABELS = {
    any: 'Any type', income: 'Income only', expense: 'Expense only'
  };

  let cachedRules = [];
  let refreshSeq = 0;

  // An explicit edit supersedes any read in flight so a late response cannot
  // repaint the list with the state the user just changed. Superseded reads
  // skip their own completion event in finally.
  function supersedeRefresh() {
    refreshSeq += 1;
    return refreshSeq;
  }

  function engine() {
    const api = window.VMCategoryRules;
    if (!api || !Array.isArray(api.CATEGORIES) ||
        typeof api.normalizeRule !== 'function' ||
        typeof api.normalizeRules !== 'function') return null;
    return api;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function valueOf(id) {
    const element = document.getElementById(id);
    return element ? String(element.value || '').trim() : '';
  }

  function setError(text) {
    const error = document.getElementById('ruleError');
    if (error) error.textContent = text;
  }

  function setStatus(text) {
    const status = document.getElementById('ruleStatus');
    if (status) status.textContent = text;
  }

  function categories() {
    const api = engine();
    const options = [];
    if (api) {
      api.CATEGORIES.forEach((entry) => {
        const id = entry && entry.key != null ? String(entry.key) : '';
        const label = entry && entry.label != null ? String(entry.label) : id;
        if (id && !options.some((option) => option.id === id)) {
          options.push({ id, label });
        }
      });
    }
    if (!options.some((option) => option.id === 'salary')) {
      options.push({ id: 'salary', label: 'Salary' });
    }
    return options;
  }

  function populateCategories() {
    const select = document.getElementById('ruleCategory');
    if (!select) return;
    const previous = valueOf('ruleCategory');
    const options = categories();
    select.innerHTML = '<option value="">Choose a category</option>' + options.map((option) => (
      '<option value="' + escapeHtml(option.id) + '">' + escapeHtml(option.label) + '</option>'
    )).join('');
    select.value = options.some((option) => option.id === previous) ? previous : '';
  }

  function categoryLabel(id) {
    const found = categories().find((option) => option.id === id);
    return found ? found.label : id;
  }

  // Validation happens before the shared normaliser so each failure gets a
  // stable, local message. The engine still owns the canonical rule shape.
  function draftRule() {
    const api = engine();
    const pattern = valueOf('rulePattern');
    const category = valueOf('ruleCategory');
    const type = valueOf('ruleType') || 'any';
    const priorityText = valueOf('rulePriority');
    if (!pattern || pattern.length > 80 || /[\u0000-\u001F\u007F]/.test(pattern)) {
      return { error: PATTERN_ERROR };
    }
    if (!category || !categories().some((option) => option.id === category)) {
      return { error: CATEGORY_ERROR };
    }
    if (!/^\d+$/.test(priorityText)) return { error: PRIORITY_ERROR };
    const priority = Number(priorityText);
    if (!Number.isInteger(priority) || priority < 0 || priority > 100) {
      return { error: PRIORITY_ERROR };
    }
    if (!api) return { error: SAVE_ERROR };
    let normalized = null;
    try {
      normalized = api.normalizeRule({
        pattern,
        category,
        type: TYPE_LABELS[type] ? type : 'any',
        priority,
        enabled: true
      });
    } catch (failure) {
      return { error: SAVE_ERROR };
    }
    if (!normalized) return { error: SAVE_ERROR };
    return { rule: normalized };
  }

  function ruleRow(rule) {
    const item = rule || {};
    const id = item.id == null ? '' : String(item.id);
    const pattern = item.pattern == null ? '' : String(item.pattern);
    const category = item.category == null ? '' : String(item.category);
    const type = item.type == null ? 'any' : String(item.type);
    const priority = item.priority == null ? 0 : String(item.priority);
    const enabled = item.enabled !== false;
    const toggleLabel = (enabled ? 'Disable rule for ' : 'Enable rule for ') + pattern;
    return '<div class="rule-item" data-rule-id="' + escapeHtml(id) + '">' +
      '<div class="rule-main">' +
      '<span class="rule-pattern">' + escapeHtml(pattern) + '</span>' +
      '<span class="rule-category">' + escapeHtml(categoryLabel(category)) + '</span>' +
      '<span class="rule-type">' + escapeHtml(TYPE_LABELS[type] || 'Any type') + '</span>' +
      '<span class="rule-priority">Priority ' + escapeHtml(priority) + '</span>' +
      '</div><div class="rule-actions">' +
      '<label class="rule-enabled">' +
      '<input type="checkbox" class="rule-enabled-toggle" data-rule-toggle="' +
      escapeHtml(id) + '" aria-label="' + escapeHtml(toggleLabel) + '"' +
      (enabled ? ' checked' : '') + '><span>Enabled</span></label>' +
      '<button type="button" class="outline rule-delete" data-rule-delete="' +
      escapeHtml(id) + '" aria-label="' + escapeHtml('Delete rule for ' + pattern) +
      '">Delete</button></div></div>';
  }

  function renderRules(rows) {
    const root = document.getElementById('ruleList');
    if (!root) return;
    const api = engine();
    let list = [];
    if (api) {
      try {
        const normalized = api.normalizeRules(rows);
        list = Array.isArray(normalized) ? normalized : [];
      } catch (failure) { list = []; }
    }
    if (!list.length) {
      root.innerHTML = '<p class="empty-state">' + escapeHtml(EMPTY) + '</p>';
      return;
    }
    root.innerHTML = list.map(ruleRow).join('');
  }

  async function refresh() {
    const button = document.getElementById('ruleSaveBtn');
    const seq = ++refreshSeq;
    if (button) button.disabled = true;
    try {
      const rows = await window.DataProvider.listCategoryRules();
      if (seq !== refreshSeq) return;
      cachedRules = Array.isArray(rows) ? rows : [];
      renderRules(cachedRules);
    } catch (failure) {
      if (seq !== refreshSeq) return;
      cachedRules = [];
      setError(SAVE_ERROR);
      renderRules([]);
    } finally {
      if (seq === refreshSeq) {
        if (button) button.disabled = false;
        document.dispatchEvent(new Event('vm:rules-refreshed'));
      }
    }
  }

  async function saveRule() {
    const draft = draftRule();
    if (draft.error) {
      setError(draft.error);
      setStatus('');
      return;
    }
    const seq = supersedeRefresh();
    const button = document.getElementById('ruleSaveBtn');
    if (button) button.disabled = true;
    try {
      const record = Object.assign({}, draft.rule);
      delete record.id; // Save always creates a new rule; edits use the toggle.
      await window.DataProvider.saveCategoryRule(record);
      const patternInput = document.getElementById('rulePattern');
      if (patternInput) patternInput.value = '';
      const priorityInput = document.getElementById('rulePriority');
      if (priorityInput) priorityInput.value = '0';
      setError('');
      setStatus('Saved locally · encrypted on this device');
      await refresh();
    } catch (failure) {
      if (seq === refreshSeq) {
        setError(SAVE_ERROR);
        setStatus('');
      }
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function toggleRule(id, enabled) {
    const found = cachedRules.find((rule) => rule && String(rule.id) === String(id));
    if (!found || !engine()) return;
    const seq = supersedeRefresh();
    const button = document.getElementById('ruleSaveBtn');
    if (button) button.disabled = true;
    try {
      const updated = engine().normalizeRule(Object.assign({}, found, { enabled }));
      if (!updated) throw new Error('Invalid rule');
      await window.DataProvider.saveCategoryRule(updated);
      setError('');
      setStatus('Rule updated · local only');
      await refresh();
    } catch (failure) {
      if (seq === refreshSeq) {
        setError(SAVE_ERROR);
        setStatus('');
      }
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function deleteRule(id) {
    const found = cachedRules.find((rule) => rule && String(rule.id) === String(id));
    if (!found) return;
    const ok = window.VMModal
      ? await window.VMModal.confirm({ title: 'Delete rule', message: DELETE_CONFIRM, confirmLabel: 'Delete', danger: true })
      : window.confirm(DELETE_CONFIRM);
    if (!ok) return; // Cancelled is a no-op.
    const seq = supersedeRefresh();
    const button = document.getElementById('ruleSaveBtn');
    if (button) button.disabled = true;
    try {
      await window.DataProvider.deleteCategoryRule(String(id));
      setError('');
      setStatus('Rule deleted · local only');
      await refresh();
    } catch (failure) {
      if (seq === refreshSeq) {
        setError(SAVE_ERROR);
        setStatus('');
      }
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !document.getElementById('ruleList')) return;
    if (!engine()) {
      setError(SAVE_ERROR);
      return;
    }

    populateCategories();

    const form = document.getElementById('ruleForm');
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        saveRule();
      });
    }

    const list = document.getElementById('ruleList');
    if (list) {
      list.addEventListener('click', (event) => {
        const target = event.target;
        const button = target && target.closest ? target.closest('[data-rule-delete]') : null;
        if (!button || !list.contains(button)) return;
        deleteRule(button.getAttribute('data-rule-delete'));
      });
      list.addEventListener('change', (event) => {
        const target = event.target;
        if (!target || !target.matches || !target.matches('.rule-enabled-toggle')) return;
        toggleRule(target.getAttribute('data-rule-toggle'), target.checked);
      });
    }

    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
