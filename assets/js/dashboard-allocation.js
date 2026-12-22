// dashboard-allocation.js — read-only, on-device allocation check for the
// encrypted dashboard. VMAllocationCheck does the local math; this module only
// reads records through DataProvider, renders allowlisted fields and reacts to
// local change events. The profile selector is a local what-if: changing it
// never writes to storage or refetches records. No network, analytics or logs.

(function () {
  'use strict';

  const UNAVAILABLE = 'Allocation check is unavailable right now.';
  const FALLBACK_NOTE = 'No valid saved risk profile; showing Regular as a local fallback.';
  const PROFILES = new Set(['conservative', 'regular', 'aggressive']);
  const BUCKETS = new Set(['emergency', 'taxSavings', 'debtFunds', 'equity']);
  const STATUS_LABELS = Object.freeze({
    within: 'Within range',
    below: 'Below range',
    above: 'Above range'
  });
  const SAFE_HREFS = new Set(['#holdingsSection', '#debtPlannerSection']);

  const state = {
    accounts: [],
    holdings: [],
    loans: [],
    profile: 'regular',
    fallback: false,
    userSelected: false,
    ready: false
  };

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
    return '₹' + Math.round(safe).toLocaleString('en-IN');
  }

  function pct(value) {
    const safe = Math.min(100, Math.max(0, num(value)));
    return (Math.round(safe * 10) / 10) + '%';
  }

  function profileFrom(value) {
    const key = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return PROFILES.has(key) ? key : '';
  }

  // The ladder comes from the existing finance module. Only the four mix
  // buckets are relevant here; debtRepayment stays loan context, not a bucket.
  function ladder() {
    if (!window.VMFinance || typeof window.VMFinance.allocation !== 'function') {
      return [];
    }
    const result = window.VMFinance.allocation({
      riskProfile: state.profile,
      monthlyAmount: 100,
      holdings: state.holdings
    });
    return result && Array.isArray(result.ladder) ? result.ladder : [];
  }

  function safeLink(href, label) {
    if (!SAFE_HREFS.has(href)) return '';
    return '<a class="card-link" href="' + escapeHtml(href) + '">' +
      escapeHtml(label) + '</a>';
  }

  // A rupee gap is more actionable than a percentage gap: "Top up by ₹1.2L"
  // beats "8% under". Derived from the same engine output, no new finance math.
  function gapHtml(status, bucket, classifiedTotal) {
    const total = num(classifiedTotal);
    if (!(total > 0)) return '';
    if (status === 'below') {
      const need = num(bucket.targetMin) / 100 * total - num(bucket.amount);
      return need > 0
        ? '<span class="allocation-gap">Top up by ' + escapeHtml(money(need)) + '</span>'
        : '';
    }
    if (status === 'above') {
      const trim = num(bucket.amount) - num(bucket.targetMax) / 100 * total;
      return trim > 0
        ? '<span class="allocation-gap">Trim by ' + escapeHtml(money(trim)) + '</span>'
        : '';
    }
    return '';
  }

  function bucketRow(raw, classifiedTotal) {
    const bucket = raw && typeof raw === 'object' ? raw : {};
    const key = BUCKETS.has(bucket.key) ? bucket.key : '';
    const status = bucket.status === 'within' || bucket.status === 'below' ||
      bucket.status === 'above' ? bucket.status : 'within';
    const statusLabel = STATUS_LABELS[status];
    const range = pct(bucket.targetMin) + '–' + pct(bucket.targetMax);
    return '<div class="allocation-row" data-bucket="' + escapeHtml(key) +
      '" data-status="' + escapeHtml(status) + '">' +
      '<div class="allocation-row-head">' +
        '<span class="allocation-row-title">' + escapeHtml(bucket.label || 'Bucket') + '</span>' +
        '<span class="allocation-status" data-status="' + escapeHtml(status) + '">' +
          escapeHtml(statusLabel) + '</span>' +
      '</div>' +
      '<div class="allocation-row-meta">' +
        '<span>Amount ' + escapeHtml(money(bucket.amount)) + '</span>' +
        '<span>Mix ' + escapeHtml(pct(bucket.pct)) + '</span>' +
        '<span>Range ' + escapeHtml(range) + '</span>' +
        gapHtml(status, bucket, classifiedTotal) +
      '</div>' +
      '<div class="allocation-bar" data-status="' + escapeHtml(status) +
        '" aria-hidden="true"><i style="width:' + escapeHtml(pct(bucket.pct)) + '"></i></div>' +
      '</div>';
  }

  function noteHtml(result) {
    const notes = [];
    if (state.fallback) notes.push(FALLBACK_NOTE);
    if (result && result.message) notes.push(String(result.message));
    if (result && result.nudge) notes.push(String(result.nudge));
    if (!notes.length) return '';
    return notes.map((note) => '<span>' + escapeHtml(note) + '</span>').join(' ');
  }

  function contextHtml(result) {
    const unscored = num(result && result.unscored);
    const loanContext = num(result && result.loanContext);
    if (unscored <= 0 && loanContext <= 0) return '';
    const parts = [];
    const links = [];
    if (unscored > 0) {
      parts.push(escapeHtml(money(unscored)) + ' in holdings that could not be classified');
      links.push(safeLink('#holdingsSection', 'Review investments'));
    }
    if (loanContext > 0) {
      parts.push(escapeHtml(money(loanContext)) + ' outstanding loan principal');
      links.push(safeLink('#debtPlannerSection', 'Review loans'));
    }
    return '<strong>Context only:</strong> ' + parts.join(' · ') +
      ' ' + links.filter(Boolean).join(' ');
  }

  function renderUnavailable() {
    const list = document.getElementById('allocationList');
    const error = document.getElementById('allocationError');
    const status = document.getElementById('allocationStatus');
    const note = document.getElementById('allocationNote');
    const context = document.getElementById('allocationContext');
    if (list) list.innerHTML = '<p class="error" role="alert">' + escapeHtml(UNAVAILABLE) + '</p>';
    if (error) error.textContent = UNAVAILABLE;
    if (status) status.textContent = 'Unavailable · local only';
    if (note) note.textContent = '';
    if (context) context.textContent = '';
  }

  function render() {
    const list = document.getElementById('allocationList');
    if (!list || !state.ready) return;
    const engine = window.VMAllocationCheck;
    const currency = window.VittiCurrency;
    if (!engine || typeof engine.build !== 'function' ||
        !window.DataProvider || !currency || typeof currency.formatINR !== 'function') {
      renderUnavailable();
      return;
    }

    try {
      const result = engine.build({
        accounts: state.accounts,
        holdings: state.holdings,
        loans: state.loans,
        allocation: ladder(),
        riskProfile: state.profile
      });
      if (!result || !Array.isArray(result.buckets)) throw new Error('Invalid allocation result');
      const error = document.getElementById('allocationError');
      if (error) error.textContent = '';

      // Raw bucket statuses are meaningless with no classified assets: show
      // only the engine's honest empty message, never below/above badges.
      if (!result.hasClassifiedAssets) {
        list.innerHTML = '<p class="empty-state">' +
          escapeHtml(result.message || 'No classified assets yet.') + '</p>';
      } else {
        list.innerHTML = result.buckets.map((bucket) => bucketRow(bucket, result.classifiedTotal)).join('');
      }
      const note = document.getElementById('allocationNote');
      if (note) note.innerHTML = noteHtml(result);
      const context = document.getElementById('allocationContext');
      if (context) context.innerHTML = contextHtml(result);
      const status = document.getElementById('allocationStatus');
      if (status) {
        status.textContent = result.hasClassifiedAssets
          ? result.buckets.length + ' buckets · local only'
          : 'No classified assets · local only';
      }
    } catch (failure) {
      renderUnavailable();
    } finally {
      document.dispatchEvent(new Event('vm:allocation-refreshed'));
    }
  }

  async function refresh() {
    if (!state.ready) return;
    try {
      const [accounts, holdings, loans, snapshot] = await Promise.all([
        window.DataProvider.listAccounts(),
        window.DataProvider.listHoldings(),
        window.DataProvider.listLoans(),
        window.DataProvider.getLatestSnapshot()
      ]);
      state.accounts = Array.isArray(accounts) ? accounts : [];
      state.holdings = Array.isArray(holdings) ? holdings : [];
      state.loans = Array.isArray(loans) ? loans : [];
      const savedProfile = profileFrom(snapshot && snapshot.inputs &&
        snapshot.inputs.riskProfile);
      state.fallback = !savedProfile;
      if (!state.userSelected) state.profile = savedProfile || 'regular';
      const select = document.getElementById('allocationProfile');
      if (select) select.value = state.profile;
      render();
    } catch (failure) {
      renderUnavailable();
    }
  }

  async function init() {
    let ready = false;
    try { ready = window.AppReady ? await window.AppReady : false; } catch (failure) { ready = false; }
    if (ready !== true || !document.getElementById('allocationList')) return;
    state.ready = true;

    const select = document.getElementById('allocationProfile');
    if (select) {
      select.addEventListener('change', () => {
        const chosen = profileFrom(select.value);
        if (!chosen) return;
        state.profile = chosen;
        state.userSelected = true;
        // Local what-if only: reuse the cached records, never write or refetch.
        render();
      });
    }
    document.addEventListener('vm:records-changed', refresh);
    document.addEventListener('vm:holdings-changed', refresh);
    document.addEventListener('vm:debts-refreshed', refresh);
    window.addEventListener('vitti-currency-change', render);
    await refresh();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
