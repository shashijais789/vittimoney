// dashboard-decisions.js — local-only review questions on the Overview screen.
// It reads encrypted records through DataProvider, asks the pure VMDecisionPrompts
// engine to choose questions from already-computed runway/tax results, and renders
// them with their exact inputs. No record names, notes, ids, dates or categories
// are shown; nothing is written to storage or sent anywhere.

(function () {
  'use strict';

  const FAILURE = 'These questions could not be prepared from your saved records.';
  // Dismissal is per-tab state: it silences a question until the tab closes,
  // never touches an encrypted record, and is reset by reopening the tab.
  const DISMISS_KEY = 'vm_decision_dismissed';
  let refreshToken = 0;

  function dismissedIds() {
    try {
      const raw = sessionStorage.getItem(DISMISS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
    } catch (error) {
      return new Set();
    }
  }

  function rememberDismissed(id) {
    try {
      const ids = dismissedIds();
      ids.add(id);
      sessionStorage.setItem(DISMISS_KEY, JSON.stringify(Array.from(ids)));
    } catch (error) {
      // No session storage (private modes): the card stays hidden for this render.
    }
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

  function money(value) {
    if (window.VittiCurrency && typeof window.VittiCurrency.formatINR === 'function') {
      return window.VittiCurrency.formatINR(num(value), { digits: 0 });
    }
    return '₹' + num(value).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  function sectionBase() {
    const base = (document.body && document.body.dataset.sectionBase) || '';
    return /^(?:\.\.\/)+$/.test(base) ? base : '';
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

  function rowValue(row) {
    const value = row && row.value;
    if (row && row.unit === 'months') {
      const months = num(value);
      return escapeHtml(months + (months === 1 ? ' month' : ' months'));
    }
    return escapeHtml(money(value));
  }

  function renderCard(prompt, safeHrefs) {
    if (!prompt || !safeHrefs.has(prompt.href)) return '';
    const id = String(prompt.id || '').replace(/[^a-z0-9-]/gi, '');
    const question = String(prompt.question == null ? '' : prompt.question);
    const detail = String(prompt.detail == null ? '' : prompt.detail);
    const cta = String(prompt.cta == null ? 'Review locally' : prompt.cta);
    const why = String(prompt.why == null ? '' : prompt.why);
    const rows = Array.isArray(prompt.rows) ? prompt.rows : [];
    const href = escapeHtml(sectionBase() + prompt.href);
    const linkLabel = String(prompt.linkLabel == null ? cta : prompt.linkLabel);
    const label = escapeHtml(linkLabel);
    const inputs = rows.length
      ? '<ul class="decision-rows" role="list">' + rows.map((row) =>
        '<li class="decision-row"><span class="decision-row-label">' +
        escapeHtml(row && row.label) + '</span><span class="decision-row-value">' +
        rowValue(row) + '</span></li>').join('') + '</ul>'
      : '';
    return '<article class="dash-card decision-card" data-prompt="' + escapeHtml(id) + '">' +
      '<h3 class="decision-question">' + escapeHtml(question) + '</h3>' +
      '<p class="dash-card-sub decision-detail">' + escapeHtml(detail) + '</p>' +
      '<div class="decision-actions">' +
      '<a class="card-link decision-action" href="' + href + '" aria-label="' + label + '">' +
      escapeHtml(cta) + '</a>' +
      '<button type="button" class="decision-dismiss" data-dismiss-prompt="' +
      escapeHtml(id) + '" aria-label="Dismiss this question">Dismiss</button>' +
      '</div>' +
      '<details class="decision-inputs"><summary>Show the inputs</summary>' +
      inputs + '<p class="dash-card-sub">' + escapeHtml(why) + '</p></details>' +
      '</article>';
  }

  function setVisibility(section, status, visible, count) {
    if (!section || !status) return;
    section.hidden = !visible;
    status.textContent = visible
      ? count + (count === 1 ? ' question' : ' questions') + ' · local only · no advice'
      : 'Local only · no advice';
  }

  async function refresh() {
    const section = document.getElementById('decisionPrompts');
    const host = document.getElementById('decisionPromptCards');
    const status = document.getElementById('decisionPromptsStatus');
    const engine = window.VMDecisionPrompts;
    if (!section || !host || !status || !engine || typeof engine.build !== 'function') return;

    const token = ++refreshToken;
    setVisibility(section, status, false, 0);
    host.innerHTML = '';

    try {
      const [snapshot, accounts, loans] = await Promise.all([
        window.DataProvider.getLatestSnapshot(),
        window.DataProvider.listAccounts(),
        window.DataProvider.listLoans()
      ]);
      if (token !== refreshToken) return;

      // A fresh profile must not be prompted about tax or a buffer it cannot
      // have. One saved account or loan is enough to make the questions real.
      const accountList = Array.isArray(accounts) ? accounts : [];
      const loanList = Array.isArray(loans) ? loans : [];
      if (!accountList.length && !loanList.length) return;

      const inputs = (snapshot && snapshot.inputs) || {};
      const emiOutflow = loanList.reduce((sum, loan) => sum + Math.max(0, loanEmi(loan)), 0);
      const monthlyOutflow = Math.max(0, num(inputs.expenses)) + emiOutflow;
      const storedTargetMonths = num(inputs.paceTargetMonths);
      const targetMonths = storedTargetMonths > 0 ? storedTargetMonths : 6;
      const targetMonthsDefault = !(storedTargetMonths > 0);

      const runway = window.VMPace && typeof window.VMPace.runway === 'function'
        ? window.VMPace.runway({
          accounts: accountList,
          monthlyOutflow,
          targetMonths
        })
        : null;
      const tax = snapshot && window.VMTaxPlanner && typeof window.VMTaxPlanner.plan === 'function'
        ? window.VMTaxPlanner.plan(snapshot)
        : null;

      const prompts = engine.build({ runway, tax }, {
        formatMoney: money,
        targetMonthsDefault
      });
      if (token !== refreshToken) return;
      if (!prompts.length) return;

      const dismissed = dismissedIds();
      const visible = prompts.filter((prompt) => !dismissed.has(String(prompt && prompt.id)));
      const safeHrefs = engine.SAFE_HREFS instanceof Set
        ? engine.SAFE_HREFS
        : new Set(['planner/index.html#tool=sip-goal', 'planner/index.html#tool=income-tax']);
      const cards = visible.map((prompt) => renderCard(prompt, safeHrefs)).filter(Boolean);
      if (!cards.length) return;

      host.innerHTML = cards.join('');
      setVisibility(section, status, true, cards.length);
    } catch (error) {
      if (token !== refreshToken) return;
      host.innerHTML = '<p class="error" role="alert">' + escapeHtml(FAILURE) + '</p>';
      section.hidden = false;
      status.textContent = 'Unavailable right now · local only';
    } finally {
      if (token === refreshToken) document.dispatchEvent(new Event('vm:decisions-refreshed'));
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (error) { ready = false; }
    const host = document.getElementById('decisionPromptCards');
    if (ready !== true || !host) return;

    host.addEventListener('click', async (event) => {
      const button = event.target && event.target.closest
        ? event.target.closest('[data-dismiss-prompt]')
        : null;
      if (!button || !host.contains(button)) return;
      rememberDismissed(String(button.getAttribute('data-dismiss-prompt')));
      await refresh();
      // The focused button was replaced. Move focus to the next question or,
      // when none remain, to the status line so it is announced.
      const nextAction = host.querySelector('.decision-action');
      const status = document.getElementById('decisionPromptsStatus');
      if (nextAction) nextAction.focus();
      else if (status) {
        status.setAttribute('tabindex', '-1');
        status.focus();
      }
    });

    [
      'vm:records-changed',
      'vm:accounts-changed',
      'vm:external-change'
    ].forEach((name) => document.addEventListener(name, refresh));

    if (window.VittiCurrency && typeof window.VittiCurrency.onChange === 'function') {
      window.VittiCurrency.onChange(refresh);
    }
    await refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
