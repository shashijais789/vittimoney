// dashboard-sections-init.js — inject the shared sections and filter them by page.
// Runs immediately at the end of <body>, before the dashboard modules attach.
(function () {
  'use strict';

  // Top-level authored blocks, in the order they appear in the shared markup.
  // Companion cards follow their labelled block and inherit its group, just as
  // dashboard-screens.js assigns them a screen.
  const groups = Object.freeze({
    health: Object.freeze([
      'overviewSection', 'monthlySnapshots', 'alertsSection', 'cashflowSection',
      'cashflowHealthSection', 'checkupSection', 'budgetSection', 'spendingSection'
    ]),
    records: Object.freeze([
      'accountsSection', 'transactionsSection', 'importsSection', 'encryptedImportForm',
      'reportsSection', 'rulesSection',
      'holdingsSection', 'loansSection', 'goalsSection',
      'importForm', 'documentVaultSection', 'dataSection', 'dataHealthSection',
      'dataCheckSection', 'backupCheckSection'
    ]),
    planning: Object.freeze([
      'planSummary', 'planSetup', 'scenarioSection', 'taxPlannerSection',
      'paceSection', 'allocationSection', 'debtPlannerSection', 'householdSection',
      'myToolsSection'
    ])
  });

  // The Dashboard keeps the full legacy view with net worth first; only the
  // new Accounts and Planner pages are focused on a single group.
  const pageGroup = Object.freeze({
    accounts: 'records',
    planner: 'planning'
  });

  // Focused workspace pages render only what they own. The Planner hosts the
  // calculator workspace and the runs it produces; the plan summary, setup and
  // tool sections belong to the Dashboard Planning screen.
  const pageOnly = Object.freeze({
    planner: Object.freeze(['myToolsSection'])
  });

  // The money snapshot holds salary/income, so Accounts must own it too even
  // though Planner also uses it for projections.
  const shared = Object.freeze(['planSetup']);

  const groupById = Object.create(null);
  Object.keys(groups).forEach((group) => {
    groups[group].forEach((id) => { groupById[id] = group; });
  });

  function groupFor(id) {
    return Object.prototype.hasOwnProperty.call(groupById, id) ? groupById[id] : undefined;
  }

  window.VMPageSections = Object.freeze({ groupFor: groupFor, groups: groups });

  const main = document.querySelector('main');
  if (!main || typeof window.DASHBOARD_SECTION_HTML !== 'string') return;
  // Append so a page can place its own fixed content (a page heading, the
  // Planner's calculator tabs) ahead of the shared sections without being
  // wiped. Mark the injected blocks so the page filter below only ever hides
  // shared content and never the page's own markup.
  const owned = new Set(Array.from(main.children));
  main.insertAdjacentHTML('beforeend', window.DASHBOARD_SECTION_HTML);
  Array.from(main.children).forEach((element) => {
    if (!owned.has(element)) element.setAttribute('data-vm-section', '');
  });

  // Shared markup was authored for dashboard/index.html. Pages nested below
  // dashboard/ supply a prefix so its relative links still resolve correctly.
  const sectionBase = (document.body && document.body.dataset.sectionBase) || '';
  if (sectionBase) {
    Array.from(main.querySelectorAll('a[href]')).forEach((link) => {
      const href = link.getAttribute('href');
      if (!href || /^(?:#|https?:|mailto:|\/\/)/i.test(href)) return;
      link.setAttribute('href', sectionBase + href);
    });
    Array.from(main.querySelectorAll('[data-open-base]')).forEach((element) => {
      const base = element.getAttribute('data-open-base');
      if (base) element.setAttribute('data-open-base', sectionBase + base);
    });
  }

  const page = document.body && document.body.dataset.page;
  const activeGroup = pageGroup[page];
  if (!Object.prototype.hasOwnProperty.call(groups, activeGroup)) return;

  function applyPageFilter() {
    // The first block is the health page head; everything before the next
    // labelled block belongs to it. Companion cards inherit their section's
    // group, mirroring dashboard-screens.js.
    let current = 'health';
    Array.from(main.children).forEach((element) => {
      // Page-owned content (headings, the Planner tab strip) predates the
      // injected sections and must never be filtered.
      if (!element.hasAttribute('data-vm-section')) return;
      if (element.hasAttribute('data-page-fixed')) return;
      const group = groupFor(element.id);
      if (group) current = group;
      // Only hide blocks; never unhide forms or cards that are hidden by design.
      if (current !== activeGroup && shared.indexOf(element.id) === -1) element.hidden = true;
      // A workspace page can narrow the group down to the sections it owns.
      const only = pageOnly[page];
      if (only && only.indexOf(element.id) === -1) element.hidden = true;
    });
  }

  applyPageFilter();
  // dashboard-screens.js loads later and clears `hidden` for its active screen.
  document.addEventListener('vmscreenschange', applyPageFilter);
})();
