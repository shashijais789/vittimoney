// dashboard-focus.js — progressive disclosure for the Dashboard screens.
// Everyday blocks stay open; occasional tools move into one closed group per
// screen ("Planning tools", "More on Money"). Presentation only: the blocks
// keep their ids and data-screen tags, every deep link still works (a link
// into a closed group opens it first), and "All sections" opens every group.
// Open state is remembered per tab in sessionStorage.

(function () {
  'use strict';

  if (!document.body || document.body.getAttribute('data-page') !== 'dashboard') return;
  const main = document.querySelector('main');
  if (!main) return;

  const GROUPS = [
    {
      id: 'planningToolsGroup',
      screen: 'planning',
      title: 'Planning tools',
      sub: 'What-if scenarios, tax regimes, debt payoff, allocation check and household preview.',
      blocks: ['scenarioSection', 'taxPlannerSection', 'debtPlannerSection', 'allocationSection', 'householdSection'],
      after: 'allocationSection'
    },
    {
      id: 'moneyMoreGroup',
      screen: 'money',
      title: 'More on Money',
      sub: '90-day cash-flow outlook and weekly briefing.',
      blocks: ['outlookSection'],
      after: 'outlookSection'
    }
  ];

  function storageKey(id) { return 'vm_group_open_' + id; }
  function remembered(id) {
    try { return sessionStorage.getItem(storageKey(id)) === '1'; } catch (e) { return false; }
  }
  function remember(id, open) {
    try { sessionStorage.setItem(storageKey(id), open ? '1' : '0'); } catch (e) { /* file:// */ }
  }

  // A block is its labelled element plus the following siblings up to the
  // next element that carries its own id (the same rule the screens use).
  function blockElements(startId) {
    const start = document.getElementById(startId);
    if (!start || start.parentElement !== main) return [];
    const out = [start];
    let next = start.nextElementSibling;
    while (next && !next.id) {
      out.push(next);
      next = next.nextElementSibling;
    }
    return out;
  }

  const built = [];
  GROUPS.forEach((group) => {
    const anchor = blockElements(group.after);
    if (!anchor.length) return;
    const elements = group.blocks.map(blockElements).filter((list) => list.length);
    if (!elements.length) return;

    const details = document.createElement('details');
    details.className = 'more-tools';
    details.id = group.id;
    details.setAttribute('data-screen', group.screen);
    const count = elements.length;
    details.innerHTML = '<summary class="more-tools-summary">'
      + '<span class="more-tools-title">' + group.title + (count > 1 ? ' <span class="more-tools-count">(' + count + ')</span>' : '') + '</span>'
      + '<span class="more-tools-sub">' + group.sub + '</span>'
      + '</summary><div class="more-tools-body"></div>';
    const body = details.querySelector('.more-tools-body');

    const last = anchor[anchor.length - 1];
    main.insertBefore(details, last.nextElementSibling);
    elements.forEach((list) => list.forEach((el) => body.appendChild(el)));
    details.open = remembered(group.id);
    // Only a person's own click on the summary is remembered; opens forced by
    // "All sections" or a deep link are not a preference.
    details.querySelector(':scope > summary').addEventListener('click', () => {
      remember(group.id, !details.open);
    });
    built.push({ group, details });
  });
  if (!built.length) return;

  let lastScreen = null;
  function syncScreen(screen) {
    built.forEach(({ group, details }) => {
      details.toggleAttribute('data-screen-off', !(screen === 'all' || screen === group.screen));
      if (screen === 'all') details.open = true;
      // Leaving "All sections" returns each group to the person's own choice.
      else if (lastScreen === 'all') details.open = remembered(group.id);
    });
    lastScreen = screen;
  }

  // Open the group holding a target before anything scrolls to it.
  function openFor(id) {
    if (!id) return null;
    let target = null;
    try { target = document.getElementById(decodeURIComponent(id)); } catch (e) { target = null; }
    const details = target && target.closest && target.closest('details.more-tools');
    if (details && !details.open) details.open = true;
    return details ? target : null;
  }

  function fromHash() {
    const hash = String(location.hash || '').replace(/^#/, '');
    if (!hash || hash.indexOf('=') >= 0) return;
    openFor(hash);
  }

  document.addEventListener('vmscreenschange', (event) => {
    syncScreen(event.detail && event.detail.screen);
  });
  window.addEventListener('hashchange', fromHash);
  // Same-hash clicks do not fire hashchange: open and scroll directly.
  document.addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a[href^="#"]');
    if (!link) return;
    const id = link.getAttribute('href').slice(1);
    if (!id || id.indexOf('=') >= 0 || ('#' + id) !== location.hash) return;
    const target = openFor(id);
    if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  });

  syncScreen(window.VMScreens ? window.VMScreens.current() : 'overview');
  fromHash();

  window.VMFocusGroups = Object.freeze({ openFor });
})();
