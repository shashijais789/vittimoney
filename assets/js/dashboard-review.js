// dashboard-review.js — renders the Overview "Month in review" card from
// VMProgressNarrative. Reads encrypted records through DataProvider only;
// "Mark reviewed" stores just the month, encrypted, as a `review` snapshot.

(function () {
  'use strict';

  const N = window.VMProgressNarrative;
  if (!N) return;

  function $(id) { return document.getElementById(id); }
  function money(n) {
    return window.VittiCurrency ? window.VittiCurrency.formatINR(n) : '₹' + Math.round(n);
  }
  function today() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  let story = null;
  let reviewed = false;
  let forceShow = false;
  let running = null;
  let again = false;

  function render() {
    const host = $('monthReview');
    if (!host) return;
    if (!story || story.state === 'empty' || story.state === 'invalid') { host.hidden = true; return; }
    host.hidden = false;
    $('monthReviewMonth').textContent = story.monthLabel + ' · On this device';
    $('monthReviewHeadline').textContent = story.headline;
    const list = $('monthReviewLines');
    list.innerHTML = '';
    story.lines.forEach((line) => {
      const li = document.createElement('li');
      li.textContent = line;
      list.appendChild(li);
    });
    const next = $('monthReviewNext');
    if (story.next) {
      next.hidden = false;
      next.textContent = story.next.label;
      next.setAttribute('href', story.next.href);
    } else {
      next.hidden = true;
    }
    const collapsed = reviewed && !forceShow;
    $('monthReviewBody').hidden = collapsed;
    $('monthReviewDoneNote').hidden = !collapsed;
    $('monthReviewDone').hidden = reviewed;
  }

  // Changes that arrive mid-refresh queue exactly one more pass.
  async function refresh() {
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        const day = today();
        const [transactions, rawHistory, holdings, loans, reviews] = await Promise.all([
          DataProvider.listTransactions(),
          DataProvider.listNetWorthHistory(),
          DataProvider.listHoldings().catch(() => []),
          DataProvider.listLoans().catch(() => []),
          DataProvider.listSnapshots({ kind: 'review' }).catch(() => [])
        ]);
        // Only history on the current net-worth basis is comparable.
        const math = window.VMOverviewMath;
        const history = math && math.comparableHistory
          ? math.comparableHistory(rawHistory, holdings, loans) : rawHistory;
        const probe = N.build({ today: day, transactions: [], history: [] });
        let budgetLimits = null;
        try {
          const budget = await DataProvider.getBudget(probe.month);
          budgetLimits = budget && budget.limits ? budget.limits : null;
        } catch (e) { budgetLimits = null; }
        story = N.build({ today: day, transactions, history, budgetLimits, format: money });
        reviewed = (reviews || []).some((r) => r && r.month === story.month);
        render();
      } catch (e) {
        const host = $('monthReview');
        if (host) host.hidden = true;
      } finally {
        running = null;
        if (again) { again = false; refresh(); }
      }
    })();
    return running;
  }

  async function markReviewed() {
    if (!story) return;
    const btn = $('monthReviewDone');
    btn.disabled = true;
    try {
      const existing = (await DataProvider.listSnapshots({ kind: 'review' }))
        .find((r) => r && r.month === story.month);
      if (!existing) {
        await DataProvider.saveSnapshot({ kind: 'review', month: story.month });
      }
      reviewed = true;
      forceShow = false;
      render();
      $('monthReviewShow').focus();
    } catch (e) {
      /* the card stays as it was; nothing partial is saved */
    } finally {
      btn.disabled = false;
    }
  }

  (async function init() {
    const ready = window.AppReady ? await window.AppReady : false;
    if (ready !== true || !$('monthReview')) return;
    $('monthReviewDone').addEventListener('click', markReviewed);
    $('monthReviewShow').addEventListener('click', () => {
      forceShow = true;
      render();
      if (!$('monthReviewNext').hidden) $('monthReviewNext').focus();
    });
    ['vm:transactions-changed', 'vm:records-changed', 'vm:holdings-changed', 'vm:budget-changed', 'vm:external-change']
      .forEach((name) => document.addEventListener(name, () => { refresh(); }));
    if (window.VittiCurrency && window.VittiCurrency.onChange) window.VittiCurrency.onChange(refresh);
    refresh();
  })();
})();
