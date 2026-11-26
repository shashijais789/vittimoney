// category-rules.js — pure, on-device auto-categorisation rules. Every result
// comes from injected rows and rules only: no DOM, storage, network, timers or
// clock reads. Rule patterns are literal text, never user-supplied expressions.
// Inputs are never mutated.

(function () {
  'use strict';

  const CATEGORIES = Object.freeze([
    Object.freeze({ key: 'salary', label: 'Salary' }),
    Object.freeze({ key: 'food', label: 'Food & dining' }),
    Object.freeze({ key: 'transport', label: 'Transport' }),
    Object.freeze({ key: 'shopping', label: 'Shopping' }),
    Object.freeze({ key: 'bills', label: 'Bills & utilities' }),
    Object.freeze({ key: 'health', label: 'Health' }),
    Object.freeze({ key: 'entertainment', label: 'Entertainment' }),
    Object.freeze({ key: 'other', label: 'Other' })
  ]);
  const LIMITS = Object.freeze({ pattern: 80, rules: 100, note: 500, priority: 100 });

  const CATEGORY_KEYS = CATEGORIES.map((entry) => entry.key);
  const RULE_TYPES = ['any', 'income', 'expense'];
  const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
  const CONTROL = /[\u0000-\u001F\u007F]/;
  const MAX_TOKEN = 80;
  const DEFAULT_CATEGORY = 'other';

  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  // Timestamps are carried through as opaque, bounded text. They are never
  // generated here, so two calls with the same input always agree.
  function safeText(value) {
    return typeof value === 'string' && value.length <= MAX_TOKEN && !CONTROL.test(value)
      ? value
      : '';
  }

  function safeId(value) {
    return typeof value === 'string' && SAFE_ID.test(value) ? value : '';
  }

  function normalizeRule(input) {
    if (!isRecord(input)) return null;
    if (typeof input.pattern !== 'string') return null;

    const pattern = input.pattern.trim();
    if (!pattern || pattern.length > LIMITS.pattern || CONTROL.test(pattern)) return null;
    if (CATEGORY_KEYS.indexOf(input.category) === -1) return null;

    // Bad optional values fall back to their defaults; they are never clamped
    // into a different priority or silently interpreted as another rule type.
    const type = RULE_TYPES.indexOf(input.type) > -1 ? input.type : 'any';
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : true;
    const priority = Number.isInteger(input.priority) &&
      input.priority >= 0 && input.priority <= LIMITS.priority
      ? input.priority
      : 0;

    return {
      id: safeId(input.id),
      pattern,
      category: input.category,
      type,
      enabled,
      priority,
      createdAt: safeText(input.createdAt),
      updatedAt: safeText(input.updatedAt)
    };
  }

  // Code-unit ordering is stable across browser locales; localeCompare is not.
  function compareText(a, b) {
    return a < b ? -1 : (a > b ? 1 : 0);
  }

  function compareRules(a, b) {
    if (a.priority !== b.priority) return b.priority - a.priority;
    if (a.pattern.length !== b.pattern.length) return b.pattern.length - a.pattern.length;
    const byPattern = compareText(a.pattern, b.pattern);
    return byPattern !== 0 ? byPattern : compareText(a.id, b.id);
  }

  function normalizeRules(list) {
    if (!Array.isArray(list)) return Object.freeze([]);

    const seen = Object.create(null);
    const rules = [];
    list.forEach(function (entry) {
      const rule = normalizeRule(entry);
      if (!rule) return;
      if (rule.id) {
        if (seen[rule.id]) return;
        seen[rule.id] = true;
      }
      rules.push(rule);
    });

    rules.sort(compareRules);
    return Object.freeze(rules.slice(0, LIMITS.rules));
  }

  // Rules are already normalised by the caller; matching is a plain,
  // case-insensitive substring test. No expression is built from a pattern.
  function matchNormalized(note, type, rules) {
    const text = (typeof note === 'string' ? note.slice(0, LIMITS.note) : '').toLowerCase();
    const wanted = type === 'income' || type === 'expense' ? type : 'expense';

    for (let i = 0; i < rules.length; i += 1) {
      const rule = rules[i];
      if (!rule.enabled) continue;
      if (rule.type !== 'any' && rule.type !== wanted) continue;
      if (text.includes(rule.pattern.toLowerCase())) {
        return { id: rule.id, category: rule.category, pattern: rule.pattern };
      }
    }
    return null;
  }

  function matchRule(note, type, rules) {
    return matchNormalized(note, type, normalizeRules(rules));
  }

  function cloneRow(row) {
    return Object.assign({}, row);
  }

  function changesOf(plan) {
    return plan && Array.isArray(plan.changes) ? plan.changes : [];
  }

  function planCategories(rows, rules) {
    const source = Array.isArray(rows) ? rows : [];
    const normalized = normalizeRules(rules);
    const clones = source.map(cloneRow);
    const changes = [];

    source.forEach(function (row, index) {
      if (!row || row.include === false || row.duplicate) return;
      const matched = matchNormalized(row.note, row.type, normalized);
      if (!matched) return;
      const from = row.category == null || row.category === '' ? DEFAULT_CATEGORY : row.category;
      if (matched.category === from) return;

      clones[index].category = matched.category;
      changes.push(Object.freeze({
        index,
        from,
        to: matched.category,
        ruleId: matched.id
      }));
    });

    return Object.freeze({
      rows: Object.freeze(clones),
      changes: Object.freeze(changes)
    });
  }

  // A change is applied only while the row still has the category the plan
  // recorded, so a user edit made after review is never overwritten.
  function applyPlan(rows, plan) {
    const clones = (Array.isArray(rows) ? rows : []).map(cloneRow);
    changesOf(plan).forEach(function (change) {
      if (!isRecord(change) || !Number.isInteger(change.index)) return;
      const row = clones[change.index];
      if (row && row.category === change.from) row.category = change.to;
    });
    return clones;
  }

  function undoPlan(rows, plan) {
    const clones = (Array.isArray(rows) ? rows : []).map(cloneRow);
    changesOf(plan).forEach(function (change) {
      if (!isRecord(change) || !Number.isInteger(change.index)) return;
      const row = clones[change.index];
      if (row && row.category === change.to) row.category = change.from;
    });
    return clones;
  }

  const API = Object.freeze({
    CATEGORIES,
    LIMITS,
    normalizeRule,
    normalizeRules,
    matchRule,
    planCategories,
    applyPlan,
    undoPlan
  });

  window.VMCategoryRules = API;
})();
