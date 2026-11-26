// dashboard-screens.js — grouped views for the dashboard.
//
// The dashboard keeps every section in one document so deep links, the section
// rail and the local-only modules continue to work. This module decides which
// group is on screen: a calm Overview by default, with dedicated Money,
// Records, Planning and Vault views. "All sections" remains available for
// people who want the old single-stream layout.
//
// State is derived from the URL hash first, then a per-tab session preference.
// No data is read from storage other than that preference, and nothing is sent
// anywhere.

(function () {
  'use strict';

  const SCREENS = ['overview', 'money', 'records', 'planning', 'vault', 'all'];
  const STORAGE_KEY = 'vm_dashboard_view';

  // Every id that can start a section on the dashboard. Companion cards and
  // forms inherit the screen of the labelled block before them.
  const SCREEN_BY_ID = Object.freeze({
    overviewSection: 'overview',
    monthlySnapshots: 'overview',
    alertsSection: 'overview',
    cashflowSection: 'money',
    cashflowHealthSection: 'money',
    checkupSection: 'money',
    outlookSection: 'money',
    budgetSection: 'money',
    spendingSection: 'money',
    accountsSection: 'records',
    transactionsSection: 'records',
    reportsSection: 'records',
    rulesSection: 'records',
    householdSection: 'records',
    planSummary: 'planning',
    planSetup: 'planning',
    scenarioSection: 'planning',
    taxPlannerSection: 'planning',
    paceSection: 'planning',
    goalsSection: 'planning',
    loansSection: 'planning',
    debtPlannerSection: 'planning',
    holdingsSection: 'planning',
    allocationSection: 'planning',
    importForm: 'vault',
    myToolsSection: 'vault',
    dataSection: 'vault',
    encryptedImportForm: 'vault',
    importStatus: 'vault',
    deleteProfileForm: 'vault',
    dataCheckSection: 'vault',
    backupCheckSection: 'vault'
  });

  const main = document.querySelector('main');
  const nav = document.getElementById('dashScreens');
  if (!main || !nav) return;

  const buttons = Array.from(nav.querySelectorAll('button[data-screen]'));
  let current = 'overview';
  let ready = false;

  // Assign a screen to each top-level block. The rail and page heading are
  // intentionally left untagged so they stay visible on every view.
  let assigned = null;
  Array.from(main.children).forEach((element) => {
    if (element.id && Object.prototype.hasOwnProperty.call(SCREEN_BY_ID, element.id)) {
      assigned = SCREEN_BY_ID[element.id];
    }
    if (assigned) element.setAttribute('data-screen', assigned);
  });
  const blocks = Array.from(main.children).filter(
    (element) => element.hasAttribute('data-screen'));

  function readPreference() {
    try {
      const value = sessionStorage.getItem(STORAGE_KEY);
      return SCREENS.includes(value) ? value : null;
    } catch (e) {
      return null;
    }
  }

  function remember(screen) {
    try { sessionStorage.setItem(STORAGE_KEY, screen); } catch (e) { /* file:// */ }
  }

  function apply(screen) {
    current = SCREENS.includes(screen) ? screen : 'overview';
    const showAll = current === 'all';
    blocks.forEach((element) => {
      element.hidden = !showAll && element.getAttribute('data-screen') !== current;
    });
    buttons.forEach((button) => {
      if (button.getAttribute('data-screen') === current) {
        button.setAttribute('aria-current', 'page');
      } else {
        button.removeAttribute('aria-current');
      }
    });
    remember(current);
    document.dispatchEvent(new CustomEvent('vmscreenschange', {
      detail: { screen: current }
    }));
  }

  function focusActiveTab() {
    if (!ready) return;
    const active = buttons.find((button) => button.getAttribute('data-screen') === current);
    // The tabs live in the account overlay now. A hash change must not pull
    // focus into a hidden panel, so only focus a genuinely visible nav.
    if (active && !nav.closest('[hidden]')) active.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function scrollToSection(id) {
    const ready = window.AppReady === undefined ? true : window.AppReady;
    Promise.resolve(ready).then(() => {
      requestAnimationFrame(() => {
        const target = document.getElementById(id);
        if (target && !target.closest('[hidden]')) target.scrollIntoView({ block: 'start' });
      });
    });
  }

  function applyFromLocation() {
    const hash = String(location.hash || '').replace(/^#/, '');
    const screenMatch = /^screen=([a-z]+)$/.exec(hash);
    if (screenMatch && SCREENS.includes(screenMatch[1])) {
      apply(screenMatch[1]);
      focusActiveTab();
      return;
    }
    if (Object.prototype.hasOwnProperty.call(SCREEN_BY_ID, hash)) {
      // A saved "All sections" preference keeps legacy deep links unchanged.
      apply(readPreference() === 'all' ? 'all' : SCREEN_BY_ID[hash]);
      scrollToSection(hash);
      return;
    }
    apply(readPreference() || 'overview');
  }

  buttons.forEach((button) => {
    button.addEventListener('click', () => {
      const screen = button.getAttribute('data-screen');
      if (!SCREENS.includes(screen)) return;
      if (String(location.hash || '') === '#screen=' + screen) {
        apply(screen);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        location.hash = 'screen=' + screen;
      }
    });
  });

  window.addEventListener('hashchange', applyFromLocation);
  applyFromLocation();
  ready = true;

  window.VMScreens = Object.freeze({
    current: () => current,
    screenFor: (id) => SCREEN_BY_ID[id] || 'overview',
    activate: (screen) => apply(screen)
  });
})();
