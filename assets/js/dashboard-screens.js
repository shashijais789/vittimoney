// dashboard-screens.js — grouped views for the dashboard.
//
// The dashboard keeps every section in one document so deep links, the section
// rail and the local-only modules continue to work. This module decides which
// group is on screen: Overview on a fresh signed-in landing, with dedicated
// Money, Accounts (records), Plan (planning) and Documents & backup (vault)
// views, switched from the global nav, plus the legacy "All sections" stream.
//
// State is derived from the URL hash first, then a per-tab session preference.
// No data is read from storage other than that preference, and nothing is sent
// anywhere.

(function () {
  'use strict';

  const SCREENS = ['overview', 'money', 'records', 'planning', 'vault', 'all'];
  const STORAGE_KEY = 'vm_dashboard_view';

  // One title model for every view. The profile name is injected by dashboard.js
  // and only appears on the Overview and legacy all-sections greeting.
  const HEADINGS = Object.freeze({
    overview: { title: 'Hi, {name}', sub: 'Here is your financial snapshot.' },
    money: { title: 'Money', sub: 'What you can spend, your budget and what needs attention.' },
    records: { title: 'Accounts', sub: 'Balances, transactions, imports and rules.' },
    planning: { title: 'Plan', sub: 'Your plan, goals, loans and investments.' },
    vault: { title: 'Documents & backup', sub: 'Documents, backups and local data checks.' },
    all: { title: 'Hi, {name}', sub: 'Every section in one local-only stream.' }
  });

  // Every id that can start a section on the dashboard. Companion cards and
  // forms inherit the screen of the labelled block before them.
  const SCREEN_BY_ID = Object.freeze({
    overviewSection: 'overview',
    monthlySnapshots: 'overview',
    thisWeekSection: 'money',
    budgetSection: 'money',
    monthlyReviewSection: 'money',
    attentionSection: 'money',
    alertsSection: 'money',
    cashflowSection: 'money',
    cashflowHealthSection: 'money',
    checkupSection: 'money',
    outlookSection: 'money',
    spendingSection: 'money',
    accountsSection: 'records',
    transactionsSection: 'records',
    importsSection: 'records',
    reportsSection: 'records',
    rulesSection: 'records',
    householdSection: 'planning',
    documentVaultSection: 'vault',
    documentVaultForm: 'vault',
    planSummary: 'planning',
    planDependency: 'planning',
    planSetup: 'planning',
    scenarioSection: 'planning',
    taxPlannerSection: 'planning',
    paceSection: 'planning',
    goalsSection: 'planning',
    loansSection: 'planning',
    debtPlannerSection: 'planning',
    holdingsSection: 'planning',
    allocationSection: 'planning',
    importForm: 'records',
    // Saved runs live on the Planner workspace so the same list is not repeated
    // on the Planning screen. The legacy "All sections" stream still shows it.
    myToolsSection: 'planner',
    dataSection: 'vault',
    encryptedImportForm: 'records',
    importStatus: 'vault',
    dataHealthSection: 'vault',
    dataCheckSection: 'vault',
    backupCheckSection: 'vault'
  });

  const main = document.querySelector('main');
  if (!main || !document.body || document.body.dataset.page !== 'dashboard') return;

  // The screen controls are the global nav's destination links (app.js).
  // A signed-in dashboard with no hash and no saved preference opens on the
  // financial-health Overview. All sections remains an explicit choice.
  let current = 'overview';
  let ready = false;
  let profileName = 'there';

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

  function applyHeading() {
    const title = document.getElementById('welcomeTitle');
    const sub = document.getElementById('welcomeSub');
    if (!title || !sub) return;
    const heading = HEADINGS[current] || HEADINGS.overview;
    title.textContent = heading.title.replace('{name}', profileName);
    sub.textContent = heading.sub;
    // Plan is the one screen with a companion page: the calculators.
    const actions = document.getElementById('screenActions');
    if (actions) actions.hidden = current !== 'planning';
  }

  function apply(screen) {
    current = SCREENS.includes(screen) ? screen : 'overview';
    const showAll = current === 'all';
    blocks.forEach((element) => {
      // A separate attribute, not `hidden`: blocks also hide themselves when
      // they have nothing to show, and switching screens must not undo that
      // (an un-hidden empty block shifted the layout under the reader).
      element.toggleAttribute('data-screen-off', !showAll && element.getAttribute('data-screen') !== current);
    });
    if (typeof window.VMNavSync === 'function') window.VMNavSync(current);
    remember(current);
    applyHeading();
    document.dispatchEvent(new CustomEvent('vmscreenschange', {
      detail: { screen: current }
    }));
  }

  function focusActiveTab() {
    if (!ready) return;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function scrollToSection(id) {
    const ready = window.AppReady === undefined ? true : window.AppReady;
    Promise.resolve(ready).then(() => {
      requestAnimationFrame(() => {
        const target = document.getElementById(id);
        if (target && !target.closest('[hidden],[data-screen-off]')) target.scrollIntoView({ block: 'start' });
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

  // The nav links point at dashboard/index.html#screen=…, so on this page a
  // click is only a hash change. Clicking the screen you are on scrolls to top.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest && event.target.closest('.nav-primary a[data-screen]');
    if (!link) return;
    const screen = link.getAttribute('data-screen');
    if (!SCREENS.includes(screen)) return;
    event.preventDefault();
    if (String(location.hash || '') === '#screen=' + screen) {
      apply(screen);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      location.hash = 'screen=' + screen;
    }
  });

  window.addEventListener('hashchange', applyFromLocation);
  applyFromLocation();
  ready = true;

  window.VMScreens = Object.freeze({
    current: () => current,
    screenFor: (id) => SCREEN_BY_ID[id] || 'overview',
    activate: (screen) => apply(screen),
    setHeading: (name) => {
      profileName = typeof name === 'string' && name.trim() ? name.trim() : 'there';
      applyHeading();
    }
  });
})();
