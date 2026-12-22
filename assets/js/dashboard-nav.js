// dashboard-nav.js — sticky, grouped index for the long dashboard page.
// Links use the section ids that already exist in dashboard/index.html; the
// active link follows scroll position and is exposed with aria-current.

(function () {
  'use strict';

  const GROUPS = [
    {
      label: 'Net worth',
      items: [
        ['overviewSection', 'Net worth'],
        ['monthlySnapshots', 'Monthly snapshots'],
        ['planSetup', 'Money snapshot']
      ]
    },
    {
      label: 'Money',
      items: [
        ['thisWeekSection', 'This week'],
        ['budgetSection', 'Budget'],
        ['monthlyReviewSection', 'Cash flow & spending'],
        ['cashflowHealthSection', '3-month trend'],
        ['alertsSection', 'Alerts'],
        ['checkupSection', 'Transaction check-up'],
        ['outlookSection', '90-day outlook']
      ]
    },
    {
      label: 'Records',
      items: [
        ['accountsSection', 'Accounts'],
        ['transactionsSection', 'Transactions'],
        ['reportsSection', 'Custom reports'],
        ['rulesSection', 'Categorisation rules']
      ]
    },
    {
      label: 'Planning',
      items: [
        ['goalsSection', 'Goals'],
        ['loansSection', 'Loans'],
        ['debtPlannerSection', 'Debt planner'],
        ['scenarioSection', 'What-if'],
        ['taxPlannerSection', 'Tax planner'],
        ['paceSection', 'Goal pace'],
        ['holdingsSection', 'Investments'],
        ['allocationSection', 'Allocation check'],
        ['householdSection', 'Household preview']
      ]
    },
    { label: 'Data', items: [['documentVaultSection', 'Document vault'], ['dataSection', 'Backup']] }
  ];

  const rail = document.getElementById('dashRail');
  if (!rail) return;

  const sections = [];
  GROUPS.forEach((group) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'dash-rail-group';
    const label = document.createElement('span');
    label.className = 'dash-rail-label';
    label.textContent = group.label;
    wrapper.appendChild(label);

    group.items.forEach(([id, text]) => {
      const target = document.getElementById(id);
      if (!target) return;
      const link = document.createElement('a');
      link.href = '#' + id;
      link.textContent = text;
      link.addEventListener('click', (event) => {
        event.preventDefault();
        if (window.VMScreens) {
          const screen = window.VMScreens.screenFor(id);
          const active = window.VMScreens.current();
          if (screen && active !== 'all' && active !== screen) {
            window.VMScreens.activate(screen);
          }
        }
        setActive(link);
        target.scrollIntoView({ block: 'start' });
        try { history.replaceState(null, '', '#' + id); } catch (e) { /* file:// */ }
      });
      wrapper.appendChild(link);
      sections.push({ link, target });
    });
    if (wrapper.querySelector('a')) rail.appendChild(wrapper);
  });
  if (!sections.length) {
    rail.hidden = true;
    return;
  }

  function keepLinkVisible(link) {
    // The index is a vertical list inside the overlay, and may be hidden in
    // the source host before app.js moves it. There is nothing to scroll in
    // either case, so avoid measuring a zero-width box.
    if (!rail.scrollTo || !rail.clientWidth || rail.scrollWidth <= rail.clientWidth) return;
    const left = link.offsetLeft - 12;
    const right = left + link.offsetWidth + 24 - rail.clientWidth;
    if (left < rail.scrollLeft) rail.scrollTo({ left, behavior: 'smooth' });
    else if (right > rail.scrollLeft) rail.scrollTo({ left: right, behavior: 'smooth' });
  }

  function setActive(link) {
    sections.forEach((section) => {
      const active = section.link === link;
      section.link.classList.toggle('active', active);
      if (active) section.link.setAttribute('aria-current', 'location');
      else section.link.removeAttribute('aria-current');
    });
    keepLinkVisible(link);
  }

  function update() {
    const visible = sections.filter((section) => (
      !section.target.hidden && !section.target.closest('[hidden],[data-screen-off]')));
    if (!visible.length) return;
    const navHeight = parseFloat(getComputedStyle(document.documentElement)
      .getPropertyValue('--nav-height')) || 68;
    const line = navHeight + 20;
    let current = visible[0].link;
    const atBottom = window.innerHeight + window.scrollY
      >= document.documentElement.scrollHeight - 4;
    if (atBottom) {
      current = visible[visible.length - 1].link;
    } else {
      visible.forEach((section) => {
        if (section.target.getBoundingClientRect().top <= line) current = section.link;
      });
    }
    setActive(current);
  }

  // Eleven small sections are cheap to measure, so avoid a requestAnimationFrame
  // handle that can stay pending when the tab loads in the background.
  function schedule() { update(); }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  if (window.AppReady) Promise.resolve(window.AppReady).then(schedule);
  schedule();
})();
