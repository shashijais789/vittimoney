// dashboard-pace.js — on-device goal pacing and emergency-fund runway for the
// encrypted dashboard. The pure engine does the math; this module reads records
// through DataProvider, renders the result and never writes to storage or the
// network. Control edits are local what-ifs and are never saved.

(function () {
  'use strict';

  const DASH = '—';
  const FAILURE = 'Goal pace could not be calculated from your saved records.';
  const EMPTY = 'Set up your money snapshot to see goal pace.';
  const CONTROLS = Object.freeze({
    paceOutflow: { label: 'Monthly essentials', fallback: 0, min: 0, max: 1e9 },
    paceTargetMonths: { label: 'Target months', fallback: 6, min: 1, max: 60, integer: true },
    paceAnnualRate: { label: 'Assumed annual return', fallback: 8, min: 0, max: 30 }
  });
  const GOAL_STATUS = Object.freeze({
    met: 'Met',
    'no-target': 'Not started',
    overdue: 'No date',
    'on-track': 'On track',
    'no-plan': 'Needs more',
    behind: 'Behind'
  });
  const RUNWAY_STATUS = Object.freeze({
    'needs-outflow': 'Add monthly outflow',
    covered: 'Target met',
    partial: 'Partial cover',
    none: 'No cash cover'
  });

  let defaultsApplied = false;
  const touched = new Set();
  const announcedCorrections = new Map();
  let announcedSignature = null;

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

  function localToday() {
    const now = new Date();
    const pad = (part) => String(part).padStart(2, '0');
    return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  }

  function loanEmi(loan) {
    const supplied = num(loan && (loan.monthlyEmi != null ? loan.monthlyEmi : loan.emi));
    if (supplied > 0) return supplied;
    const principal = num(loan && (loan.principal != null ? loan.principal : loan.amount));
    const months = Math.floor(num(loan && (loan.monthsRemaining != null
      ? loan.monthsRemaining : loan.months)));
    if (!(principal > 0) || !(months > 0)) return 0;
    if (!window.VMFinance || typeof window.VMFinance.emi !== 'function') return 0;
    return num(window.VMFinance.emi({
      principal,
      annualRate: num(loan && (loan.annualRate != null ? loan.annualRate : loan.rate)),
      months
    }).monthlyEmi);
  }

  // Seed the what-if controls once, from the encrypted baseline and loans.
  // Only fields the user has never edited are filled; nothing is written back.
  function prefillDefaults(snapshot, loans) {
    if (defaultsApplied) return;
    const inputs = (snapshot && snapshot.inputs) || {};
    const expenses = Math.max(0, num(inputs.expenses));
    const emiOutflow = (Array.isArray(loans) ? loans : []).reduce(
      (sum, loan) => sum + Math.max(0, loanEmi(loan)), 0);
    const defaults = {
      paceOutflow: String(expenses + emiOutflow),
      paceTargetMonths: String(num(inputs.paceTargetMonths) || 6),
      paceAnnualRate: String(num(inputs.paceAnnualRate) || 8)
    };
    Object.keys(CONTROLS).forEach((id) => {
      const input = document.getElementById(id);
      if (!input || touched.has(id)) return;
      input.value = defaults[id];
    });
    defaultsApplied = true;
  }

  // Clamp in the visible field as well as the calculation: the estimate must
  // never silently differ from the number the user can see.
  function normalizeControls() {
    const messages = [];
    Object.keys(CONTROLS).forEach((id) => {
      const input = document.getElementById(id);
      if (!input) return;
      const meta = CONTROLS[id];
      const raw = String(input.value).trim();
      let value = meta.fallback;
      if (raw && Number.isFinite(Number(raw))) value = Number(raw);
      let clamped = Math.min(meta.max, Math.max(meta.min, value));
      if (meta.integer) clamped = Math.round(clamped);
      const text = String(clamped);
      if (input.value !== text) input.value = text;
      if (raw && Number(raw) !== clamped) {
        messages.push({ id, message: meta.label + ' was set to ' + text + '.' });
      }
    });
    return messages;
  }

  function signature() {
    return Object.keys(CONTROLS).map((id) => {
      const input = document.getElementById(id);
      return id + ':' + (input ? String(input.value) : '');
    }).join('|');
  }

  // Shared by blur/change, Enter and Run. A correction survives every event
  // from the edit that caused it; a later valid edit clears the alert instead
  // of leaving stale text behind.
  function syncControlNotes() {
    const corrections = normalizeControls();
    const after = signature();
    if (corrections.length) {
      announcedCorrections.clear();
      corrections.forEach((item) => announcedCorrections.set(item.id, item.message));
      announcedSignature = after;
    } else if (announcedSignature !== null && announcedSignature !== after) {
      announcedCorrections.clear();
      announcedSignature = null;
    }
    const notes = Array.from(announcedCorrections.values());
    const error = document.getElementById('paceError');
    if (error) error.textContent = notes.join(' ');
    return notes;
  }

  function applyControlCorrections() { syncControlNotes(); }

  function metric(key, label, value) {
    return '<li class="pace-metric" data-pace-metric="' + escapeHtml(key) + '">' +
      '<span class="pace-metric-label">' + escapeHtml(label) + '</span>' +
      '<span class="pace-metric-value">' + escapeHtml(value) + '</span></li>';
  }

  function runwayMetric(key, label, value) {
    return '<li class="pace-metric" data-runway-metric="' + escapeHtml(key) + '">' +
      '<span class="pace-metric-label">' + escapeHtml(label) + '</span>' +
      '<span class="pace-metric-value">' + escapeHtml(value) + '</span></li>';
  }

  function deltaText(value) {
    // Engine delta is target minus projection: positive is still to be found.
    const delta = num(value);
    if (Math.abs(delta) < 0.5) return money(0);
    return (delta > 0 ? 'Shortfall: ' : 'Surplus: ') + money(Math.abs(delta));
  }

  function prettyDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
    if (!m) return String(value || '');
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
      .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function goalCard(goal, index) {
    const row = goal || {};
    const status = GOAL_STATUS[row.status] || 'Local estimate';
    const months = row.months == null || !Number.isFinite(Number(row.months))
      ? DASH : String(Math.max(0, Math.round(num(row.months))));
    const targetDate = row.targetDate ? String(row.targetDate) : '';
    const targetNote = targetDate
      ? '<p class="pace-card-note">Target date: ' + escapeHtml(prettyDate(targetDate)) + '</p>'
      : '';
    const lump = num(row.lumpSumRequired);
    const lumpNote = lump > 0
      ? '<p class="pace-card-note">Lump sum needed: ' + escapeHtml(money(lump)) + '</p>'
      : '';
    return '<article class="pace-goal" data-pace-goal data-goal="' +
      escapeHtml(row.name || 'goal-' + (index + 1)) + '" data-status="' +
      escapeHtml(row.status || 'no-plan') + '">' +
      '<h3 class="pace-card-title">' + escapeHtml(row.name || 'Savings goal') +
      '<span class="pace-badge">' + escapeHtml(status) + '</span></h3>' +
      '<ul class="pace-metrics" role="list">' +
        metric('target', 'Target', money(row.target)) +
        metric('saved', 'Saved', money(row.saved)) +
        metric('months', 'Months', months) +
        metric('monthly', 'Planned monthly', money(row.monthly) + '/mo') +
        metric('required', 'Monthly needed (with returns)', money(row.requiredMonthlySip) + '/mo') +
        metric('projected', 'Projected value', money(row.projectedValue)) +
        metric('delta', 'Shortfall / surplus', deltaText(row.delta)) +
      '</ul>' + targetNote + lumpNote + '</article>';
  }

  function runwayCard(runway) {
    const row = runway || {};
    const status = RUNWAY_STATUS[row.status] || 'Local estimate';
    const months = row.monthsCovered == null || !Number.isFinite(Number(row.monthsCovered))
      ? DASH : String(Math.round(num(row.monthsCovered) * 10) / 10);
    const gap = Math.max(0, num(row.gap));
    return '<article class="pace-runway" data-pace-runway data-status="' +
      escapeHtml(row.status || 'none') + '">' +
      '<h3 class="pace-card-title">Emergency-fund runway' +
      '<span class="pace-badge">' + escapeHtml(status) + '</span></h3>' +
      '<ul class="pace-metrics" role="list">' +
        runwayMetric('liquid', 'Bank and cash', money(row.liquidBalance)) +
        runwayMetric('targetBalance', 'Target balance', money(row.targetBalance)) +
        runwayMetric('monthsCovered', 'Months covered', months) +
        runwayMetric('gap', 'Gap', money(gap)) +
        runwayMetric('targetMonths', 'Target months', String(Math.round(num(row.targetMonths)))) +
        runwayMetric('cashAccountCount', 'Cash accounts', String(Math.max(0, Math.round(num(row.cashAccountCount))))) +
      '</ul></article>';
  }

  function notesHtml(notes) {
    const list = [];
    (Array.isArray(notes) ? notes : []).forEach((value) => {
      const text = value == null ? '' : String(value);
      if (text && list.indexOf(text) === -1) list.push(text);
    });
    if (!list.length) return '';
    return '<ul class="pace-notes" aria-label="Goal pace notes">' +
      list.map((note) => '<li>' + escapeHtml(note) + '</li>').join('') + '</ul>';
  }

  async function refresh() {
    const results = document.getElementById('paceResults');
    if (!results) return;
    const button = document.getElementById('paceRunBtn');
    let errorNotes = syncControlNotes();
    if (button) button.disabled = true;

    try {
      const [snapshot, goals, accounts, loans] = await Promise.all([
        window.DataProvider.getLatestSnapshot(),
        window.DataProvider.listGoals(),
        window.DataProvider.listAccounts(),
        window.DataProvider.listLoans()
      ]);
      if (!snapshot) {
        results.innerHTML = '<p class="empty-state">' + escapeHtml(EMPTY) +
          ' <button type="button" class="empty-state-action" data-open-plan-setup>Set up now</button></p>';
        const summary = document.getElementById('paceSummary');
        if (summary) summary.textContent = 'Nothing to pace yet · local only';
        return;
      }

      const engine = window.VMPace;
      if (!engine || typeof engine.plan !== 'function') throw new Error('Pace engine unavailable');
      prefillDefaults(snapshot, loans);
      errorNotes = syncControlNotes();
      const valueOf = (id) => num(document.getElementById(id) && document.getElementById(id).value);
      const plan = engine.plan({
        goals: Array.isArray(goals) ? goals : [],
        accounts: Array.isArray(accounts) ? accounts : [],
        monthlyOutflow: valueOf('paceOutflow'),
        targetMonths: valueOf('paceTargetMonths'),
        annualRate: valueOf('paceAnnualRate'),
        today: localToday()
      });
      if (!plan || !Array.isArray(plan.goals) || !plan.runway) {
        throw new Error('Invalid pace result');
      }

      let html = '<div class="pace-grid">';
      if (plan.goals.length) html += plan.goals.map(goalCard).join('');
      else html += '<p class="empty-state">No savings goals on this device yet.</p>';
      html += runwayCard(plan.runway) + '</div>';
      html += notesHtml(plan.notes);
      results.innerHTML = html;

      const summary = document.getElementById('paceSummary');
      if (summary) {
        const count = plan.goals.length;
        summary.textContent = 'Paced ' + count + (count === 1 ? ' goal' : ' goals') +
          ' · ' + (RUNWAY_STATUS[plan.runway.status] || 'local estimate').toLowerCase() +
          ' · local only';
      }
      if (errorNotes.length) {
        const error = document.getElementById('paceError');
        if (error) error.textContent = errorNotes.join(' ');
      }
    } catch (failure) {
      // Never surface a raw storage or calculation error to the page.
      const error = document.getElementById('paceError');
      if (error) {
        error.textContent = FAILURE + (errorNotes.length ? ' ' + errorNotes.join(' ') : '');
      }
      const summary = document.getElementById('paceSummary');
      if (summary) summary.textContent = 'Unavailable · local only';
      results.innerHTML = '';
    } finally {
      if (button) button.disabled = false;
      document.dispatchEvent(new Event('vm:pace-refreshed'));
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !document.getElementById('paceResults')) return;

    Object.keys(CONTROLS).forEach((id) => {
      const input = document.getElementById(id);
      if (!input) return;
      input.addEventListener('input', () => touched.add(id));
      input.addEventListener('change', applyControlCorrections);
      input.addEventListener('blur', applyControlCorrections);
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        applyControlCorrections();
        refresh();
      });
    });
    document.addEventListener('vm:records-changed', refresh);
    const button = document.getElementById('paceRunBtn');
    if (button) button.addEventListener('click', refresh);
    if (window.VittiCurrency && typeof window.VittiCurrency.onChange === 'function') {
      window.VittiCurrency.onChange(refresh);
    }
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
