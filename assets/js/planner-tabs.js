// planner-tabs.js — switch the embedded calculator in place on the Planner page.
// The iframe keeps its browsing context; only its src changes, so a saved run
// stays on the Planner page instead of navigating away.
(function () {
  'use strict';

  var SOURCES = Object.freeze({
    'home-loan': '../tools/home-loan/index.html?embed=1&prefill=1',
    'other-loan': '../tools/other-loan/index.html?embed=1&prefill=1',
    'income-tax': '../tools/income-tax/index.html?embed=1&prefill=1',
    'sip-goal': '../tools/sip-goal/index.html?embed=1&prefill=1',
    'ppf': '../tools/ppf/index.html?embed=1&prefill=1',
    'fire-number': '../tools/fire-number/index.html?embed=1&prefill=1'
  });
  var DEFAULT_TOOL = 'home-loan';

  // A saved run can become a record without retyping: loans open the existing
  // add page prefilled from the run, a SIP run opens the goal form prefilled.
  // Both surfaces still require an explicit Save, so nothing is written here.
  var HANDOFF = Object.freeze({
    'home-loan': { kind: 'loan', type: 'home-loan', label: 'Create a home loan from this run' },
    'other-loan': { kind: 'loan', type: 'other-loan', label: 'Create a loan from this run' },
    'sip-goal': { kind: 'goal', label: 'Add a savings goal from this run' }
  });

  var tabs = Array.prototype.slice.call(
    document.querySelectorAll('.planner-tabs [role="tab"][data-tool]'));
  var frame = document.getElementById('plannerFrame');
  var errorBox = document.getElementById('plannerFrameError');
  if (!tabs.length || !frame) return;

  var currentTool = DEFAULT_TOOL;
  var focusAfterLoad = false;
  var pendingRunId = null;
  var handoff = document.getElementById('plannerHandoff');
  var handoffText = document.getElementById('plannerHandoffText');
  var handoffLink = document.getElementById('plannerHandoffLink');
  var handoffGoal = document.getElementById('plannerHandoffGoal');
  var handoffDismiss = document.getElementById('plannerHandoffDismiss');

  function showError(show) {
    if (errorBox) errorBox.hidden = !show;
  }

  // The embedded calculator reports its content height; size the frame to it
  // so results are never trapped behind a nested scroll. Clamped as a guard
  // against a runaway measurement.
  function setFrameHeight(value) {
    var height = Math.round(Number(value));
    if (!Number.isFinite(height) || height <= 0) return;
    frame.style.height = Math.min(Math.max(height + 2, 320), 5000) + 'px';
  }

  function clearHandoff() {
    pendingRunId = null;
    if (!handoff) return;
    handoff.hidden = true;
    if (handoffLink) handoffLink.hidden = true;
    if (handoffGoal) { handoffGoal.hidden = true; handoffGoal.disabled = false; }
  }

  function showHandoff(tool, runId) {
    var config = HANDOFF[tool];
    if (!handoff || !config || !runId) { clearHandoff(); return; }
    pendingRunId = runId;
    if (handoffText) {
      handoffText.textContent = 'Run saved on this device. Turn it into a record? Nothing is written until you save.';
    }
    if (config.kind === 'loan') {
      if (handoffLink) {
        handoffLink.href = '../add/index.html?type=' + config.type +
          '&run=' + encodeURIComponent(runId);
        handoffLink.textContent = config.label;
        handoffLink.hidden = false;
      }
      if (handoffGoal) handoffGoal.hidden = true;
    } else {
      if (handoffLink) handoffLink.hidden = true;
      if (handoffGoal) {
        handoffGoal.textContent = config.label;
        handoffGoal.hidden = false;
        handoffGoal.disabled = false;
      }
    }
    handoff.hidden = false;
  }

  if (handoffDismiss) handoffDismiss.addEventListener('click', clearHandoff);

  if (handoffGoal) {
    handoffGoal.addEventListener('click', async function () {
      if (!pendingRunId || !window.DataProvider) return;
      handoffGoal.disabled = true;
      try {
        var run = await window.DataProvider.getRun(pendingRunId);
        if (!run || run.tool !== 'sip-goal') throw new Error('That run is no longer available.');
        var inputs = run.inputs || {};
        var months = Math.max(1, Math.round(Number(inputs.months) || 0));
        var target = new Date();
        target.setMonth(target.getMonth() + months);
        var goal = {
          name: 'SIP goal',
          targetAmount: Math.round(Number(inputs.target) || 0),
          saved: 0,
          targetDate: target.toISOString().slice(0, 10),
          monthlyContribution: Math.round(Number(inputs.monthlySip) || 0)
        };
        try { sessionStorage.setItem('vm_goal_prefill', JSON.stringify(goal)); } catch (e) { /* storage blocked */ }
        window.location.href = '../index.html#goalsSection';
      } catch (error) {
        if (handoffText) handoffText.textContent = error.message || 'That run could not be opened.';
        handoffGoal.disabled = false;
      }
    });
  }

  // Messages come only from this frame. The calculator posts its height and,
  // after a save, the id of the run it stored.
  window.addEventListener('message', function (event) {
    if (event.source !== frame.contentWindow) return;
    var sameOrigin = event.origin === window.location.origin ||
      (window.location.protocol === 'file:' && event.origin === 'null');
    if (!sameOrigin) return;
    var data = event.data || {};
    if (data.source !== 'vittimoney-calculator') return;
    if (data.type === 'vm:embed-height') setFrameHeight(data.height);
    else if (data.type === 'vm:run-saved') showHandoff(data.tool, data.runId);
  });

  function syncTabs(tool) {
    tabs.forEach(function (tab) {
      var active = tab.getAttribute('data-tool') === tool;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      if (active && tab.id) frame.setAttribute('aria-labelledby', tab.id);
    });
  }

  function select(tool, focusOnLoad) {
    if (!Object.prototype.hasOwnProperty.call(SOURCES, tool)) return false;
    currentTool = tool;
    focusAfterLoad = focusOnLoad !== false;
    syncTabs(tool);
    showError(false);
    clearHandoff();
    frame.style.height = '';
    frame.src = SOURCES[tool];
    return true;
  }

  frame.addEventListener('load', function () {
    if (!focusAfterLoad) return;
    focusAfterLoad = false;
    try { frame.contentWindow.focus(); } catch (e) { frame.focus(); }
  });

  frame.addEventListener('error', function () {
    focusAfterLoad = false;
    showError(true);
  });

  tabs.forEach(function (tab, index) {
    tab.addEventListener('click', function () {
      select(tab.getAttribute('data-tool'));
    });
    tab.addEventListener('keydown', function (event) {
      var next = null;
      if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
      else if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
      else if (event.key === 'Home') next = tabs[0];
      else if (event.key === 'End') next = tabs[tabs.length - 1];
      if (!next) return;
      event.preventDefault();
      next.focus();
      // Keep focus on the tab strip so repeated arrow keys keep moving tabs.
      select(next.getAttribute('data-tool'), false);
    });
  });

  window.VMPlannerTabs = Object.freeze({
    select: function (tool) { return select(tool); },
    current: function () { return currentTool; }
  });

  function toolFromHash() {
    var hash = String(location.hash || '').replace(/^#/, '');
    var m = /^tool=([a-z0-9-]+)$/.exec(hash);
    if (m && Object.prototype.hasOwnProperty.call(SOURCES, m[1])) return m[1];
    return null;
  }

  function applyFromLocation() {
    var fromHash = toolFromHash();
    if (fromHash) select(fromHash, false);
    else select(DEFAULT_TOOL, false);
  }

  window.addEventListener('hashchange', function () {
    var fromHash = toolFromHash();
    if (fromHash) select(fromHash, false);
  });

  applyFromLocation();
})();
