// dashboard-tax.js — on-device old vs new regime comparison for the encrypted
// dashboard. The engine does the tax math; this module reads the snapshot via
// DataProvider, renders the result and never writes to storage or the network.

(function () {
  'use strict';

  const DASH = '—';
  const MAX_EXTRA_80C = 1e9;
  const FAILURE = 'Tax comparison could not be calculated from your saved snapshot.';
  const REGIMES = Object.freeze({ old: 'Old regime', new: 'New regime' });
  let announcedControlNotes = [];
  let announcedForValue = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }

  function num(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  function money(value) {
    const safe = num(value);
    if (window.VittiCurrency && typeof window.VittiCurrency.formatINR === 'function') {
      return window.VittiCurrency.formatINR(safe, { digits: 0 });
    }
    return '₹' + safe.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  function uniqueNotes(groups) {
    const notes = [];
    (Array.isArray(groups) ? groups : []).forEach((group) => {
      (Array.isArray(group) ? group : []).forEach((value) => {
        const text = value == null ? '' : String(value);
        if (text && notes.indexOf(text) === -1) notes.push(text);
      });
    });
    return notes;
  }

  // Clamp in the visible field as well as the calculation: a what-if must
  // never silently differ from the number the user can see.
  function normalizeControls() {
    const messages = [];
    const input = document.getElementById('taxExtra80c');
    if (!input) return messages;
    const raw = String(input.value).trim();
    let value = 0;
    if (raw && Number.isFinite(Number(raw))) value = Number(raw);
    const clamped = Math.min(MAX_EXTRA_80C, Math.max(0, value));
    const text = String(clamped);
    if (input.value !== text) input.value = text;
    if (raw && Number(raw) !== clamped) {
      messages.push('Extra annual 80C investment was set to ' + text + '.');
    }
    return messages;
  }

  // Shared by blur/change, Enter and Run. A correction survives the run that
  // caused it (blur and change can both fire for the same edit); typing a new
  // valid value clears the alert instead of leaving stale text behind.
  function syncControlNotes() {
    const input = document.getElementById('taxExtra80c');
    const raw = input ? String(input.value).trim() : '';
    const corrections = normalizeControls();
    if (corrections.length) {
      announcedControlNotes = uniqueNotes([announcedControlNotes, corrections]);
      announcedForValue = input ? String(input.value) : null;
    } else if (announcedForValue !== null && raw !== announcedForValue) {
      announcedControlNotes = [];
      announcedForValue = null;
    }
    const error = document.getElementById('taxPlanError');
    if (error) error.textContent = announcedControlNotes.join(' ');
    return announcedControlNotes.slice();
  }

  function applyControlCorrections() { syncControlNotes(); }

  function metric(key, label, value) {
    return '<li class="tax-metric" data-metric="' + escapeHtml(key) + '">' +
      '<span class="tax-metric-label">' + escapeHtml(label) + '</span>' +
      '<span class="tax-metric-value">' + escapeHtml(value) + '</span></li>';
  }

  function regimeCard(key, regime, comparison, recommended) {
    const data = regime || {};
    const title = REGIMES[key] || key;
    const badge = recommended === key
      ? '<span class="tax-badge">Lower estimated tax: ' + escapeHtml(title) + '</span>' : '';
    const netMonthly = key === 'old' ? comparison.netMonthlyOld : comparison.netMonthlyNew;
    const rate = num(data.effectiveRate).toFixed(1) + '%';
    return '<article class="tax-card" data-regime="' + escapeHtml(key) + '" ' +
      'aria-label="' + escapeHtml(title) + ' estimate">' +
      '<h3 class="tax-card-title">' + escapeHtml(title) + badge + '</h3>' +
      '<ul class="tax-metrics" role="list">' +
        metric('tax', 'Annual tax', money(data.total)) +
        metric('taxable', 'Taxable income', money(data.taxable)) +
        metric('netMonthly', 'Net monthly', money(netMonthly) + '/mo') +
        metric('effectiveRate', 'Effective rate', rate) +
      '</ul></article>';
  }

  function differenceLine(comparison) {
    // `saving` is an absolute gap, so the winner must come from the totals
    // (the same source as the "Lower estimated tax" badge), never its sign.
    const saving = num(comparison && comparison.saving);
    const oldTotal = num(comparison && comparison.old && comparison.old.total);
    const newTotal = num(comparison && comparison.new && comparison.new.total);
    const lower = comparison && (comparison.recommended === 'old' || comparison.recommended === 'new')
      ? comparison.recommended
      : (newTotal <= oldTotal ? 'new' : 'old');
    const label = REGIMES[lower];
    const text = Math.abs(saving) < 0.5
      ? 'Difference: ₹0 (no gap between the regimes)'
      : 'Difference: ' + money(Math.abs(saving)) + ' in favour of the ' + label;
    return '<p class="dash-card-sub tax-diff">' + escapeHtml(text) +
      ' · not a guaranteed saving.</p>';
  }

  function whatIfHtml(extra, baseline, updated) {
    if (!(extra > 0)) return '';
    const before = num(baseline && baseline.comparison && baseline.comparison.old
      && baseline.comparison.old.total);
    const after = num(updated && updated.comparison && updated.comparison.old
      && updated.comparison.old.total);
    const change = before - after;
    const changeText = Math.abs(change) < 0.5
      ? money(0)
      : money(Math.abs(change)) + (change > 0 ? ' lower' : ' higher');
    return '<div class="tax-whatif" data-tax-whatif>' +
      '<p class="dash-card-sub">What-if only · extra ' + escapeHtml(money(extra)) +
      ' annual 80C, not saved.</p>' +
      '<p>Old regime tax: ' + escapeHtml(money(before)) + ' → ' +
      escapeHtml(money(after)) + ' · change ' + escapeHtml(changeText) + '.</p>' +
      '<p>New regime unchanged.</p></div>';
  }

  function utilisationHtml(rows) {
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return '';
    const body = list.map((row) => {
      const entry = row || {};
      const key = String(entry.key || '');
      const oldOnly = entry.oldRegimeOnly
        ? '<span class="tax-badge">Old regime only</span>' : '';
      return '<tr data-tax-row="' + escapeHtml(key) + '">' +
        '<th scope="row">' + escapeHtml(entry.label || key || DASH) + oldOnly + '</th>' +
        '<td class="num" data-cell="declared">' + escapeHtml(money(entry.declared)) + '</td>' +
        '<td class="num" data-cell="used">' + escapeHtml(money(entry.used)) + '</td>' +
        '<td class="num" data-cell="cap">' + escapeHtml(money(entry.cap)) + '</td>' +
        '<td class="num" data-cell="headroom">' + escapeHtml(money(entry.unused)) + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="tax-table-wrap" tabindex="0" role="region" ' +
      'aria-label="Deduction utilisation">' +
      '<table class="tax-table"><caption class="dash-card-sub">Deduction utilisation</caption>' +
      '<thead><tr><th scope="col">Deduction</th><th scope="col">Declared</th>' +
      '<th scope="col">Used</th><th scope="col">Cap</th>' +
      '<th scope="col">Headroom</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table></div>';
  }

  function notesHtml(notes) {
    const list = uniqueNotes(notes);
    if (!list.length) return '';
    return '<ul class="tax-notes" aria-label="Tax planning notes">' +
      list.map((note) => '<li>' + escapeHtml(note) + '</li>').join('') + '</ul>';
  }

  function rulesetText(comparison) {
    const parts = [comparison && comparison.asOf, comparison && comparison.statusLabel]
      .filter((part) => part != null && String(part).trim() !== '')
      .map((part) => String(part));
    return parts.length ? parts.join(' · ') : 'Estimated ruleset';
  }

  async function refresh() {
    const results = document.getElementById('taxPlanResults');
    if (!results) return;
    const summary = document.getElementById('taxPlanSummary');
    const error = document.getElementById('taxPlanError');
    const ruleset = document.getElementById('taxPlanRuleset');
    const button = document.getElementById('taxRunBtn');
    syncControlNotes();
    if (button) button.disabled = true;

    try {
      const snapshot = await window.DataProvider.getLatestSnapshot();
      if (!snapshot) {
        results.innerHTML = '<p class="empty-state">Set up your money snapshot to see your tax planner. ' +
          '<button type="button" class="empty-state-action" data-open-plan-setup>Set up now</button></p>';
        if (summary) summary.textContent = 'Nothing to compare yet · local only';
        return;
      }

      const engine = window.VMTaxPlanner;
      if (!engine || typeof engine.plan !== 'function') throw new Error('Tax engine unavailable');
      const extra = num(document.getElementById('taxExtra80c')
        ? document.getElementById('taxExtra80c').value : 0);
      const baseline = await engine.plan(snapshot);
      const updated = extra > 0 ? await engine.plan(snapshot, { extraSec80c: extra }) : null;
      if (!baseline || !baseline.comparison || !Array.isArray(baseline.rows)) {
        throw new Error('Invalid comparison result');
      }
      if (extra > 0 && (!updated || !updated.comparison || !Array.isArray(updated.rows))) {
        throw new Error('Invalid what-if result');
      }

      const displayed = extra > 0 ? updated : baseline;
      const comparison = displayed.comparison;
      const label = rulesetText(comparison);
      if (ruleset) ruleset.textContent = label;

      let html = '<div class="tax-grid">' +
        regimeCard('old', comparison.old, comparison, comparison.recommended) +
        regimeCard('new', comparison.new, comparison, comparison.recommended) +
        '</div>';
      html += differenceLine(comparison);
      html += whatIfHtml(extra, baseline, updated);
      html += utilisationHtml(displayed.rows);
      html += notesHtml([baseline.notes, displayed.notes]);
      results.innerHTML = html;

      if (summary) {
        summary.textContent = (extra > 0
          ? 'Old vs new with extra 80C what-if'
          : 'Old vs new regime') + ' · ' + label + ' · local only';
      }
    } catch (failure) {
      // Never surface a raw storage or calculation error to the page.
      if (error) error.textContent = FAILURE;
      if (summary) summary.textContent = 'Unavailable · local only';
      results.innerHTML = '';
    } finally {
      if (button) button.disabled = false;
      document.dispatchEvent(new Event('vm:tax-plan-refreshed'));
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !document.getElementById('taxPlanResults')) return;

    document.addEventListener('vm:records-changed', refresh);
    const button = document.getElementById('taxRunBtn');
    if (button) button.addEventListener('click', refresh);
    const input = document.getElementById('taxExtra80c');
    if (input) {
      input.addEventListener('change', applyControlCorrections);
      input.addEventListener('blur', applyControlCorrections);
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        applyControlCorrections();
        refresh();
      });
    }
    if (window.VittiCurrency && typeof window.VittiCurrency.onChange === 'function') {
      window.VittiCurrency.onChange(refresh);
    }
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
