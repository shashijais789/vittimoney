// app.js — Shared init for all VittiMoney pages.
//
// VM_BASE is the site root, derived from this script's own URL. Pages live at
// different depths (index.html, login/, dashboard/, calculators/<tool>/), so
// every link to a top-level section must be built from this base — a bare
// "dashboard/index.html" would resolve to "/dashboard/dashboard/index.html".
// This also keeps links working from file:// and from a GitHub Pages subpath.
window.VM_BASE = (function () {
  try {
    const script = document.currentScript;
    // Prefer the authored (relative) src so injected links stay relative too.
    const raw = (script && script.getAttribute && script.getAttribute('src')) || '';
    const authored = raw.split(/[?#]/)[0];
    const marker = 'assets/js/app.js';
    const index = authored.lastIndexOf(marker);
    if (index >= 0) {
      const prefix = authored.slice(0, index);
      if (prefix === '' || /^(\.\.?\/)+$/.test(prefix)) return prefix || './';
    }
    const src = (script && script.src) || '';
    const m = src.match(/^(.*?)\/?assets\/js\/app\.js(?:[?#].*)?$/);
    if (m) return m[1] ? m[1].replace(/\/+$/, '') + '/' : './';
  } catch (e) { /* fall through */ }
  return './';
})();

// Keyboard users reach the shared nav before any page content. Give them a
// one-keystroke bypass that lands focus on <main>. app.js runs at the end of
// <body>, so the link is prepended ahead of the nav in source and tab order.
(function () {
  if (document.querySelector('.skip-link')) return;
  // Every page now exposes a real <main> as the skip target (the homepage
  // wraps its hero + tools in one). The header.hero fallback keeps older
  // cached pages working until they are revalidated.
  // Redirect stubs load no app.js at all, so they never reach this code.
  var main = document.querySelector('main') || document.querySelector('header.hero');
  if (!main) return;
  main.id = main.id || 'main-content';
  main.setAttribute('tabindex', '-1');
  var link = document.createElement('a');
  link.className = 'skip-link';
  link.href = '#' + main.id;
  link.textContent = 'Skip to main content';
  document.body.insertBefore(link, document.body.firstChild);
})();

// One safe destination resolver for every in-app redirect. URLSearchParams has
// already decoded ?redirect= by the time this is called, so no second decode.
window.VMRedirect = function (raw) {
  const fallback = (window.VM_BASE || './') + 'dashboard/index.html';
  if (!raw) return fallback;
  try {
    const url = new URL(raw, window.location.href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'file:') return fallback;
    if (url.origin !== window.location.origin) return fallback;
    const basePath = new URL(window.VM_BASE || './', window.location.href).pathname;
    if (basePath !== '/' && !url.pathname.startsWith(basePath)) return fallback;
    return url.href;
  } catch (e) {
    return fallback;
  }
};

// Login redirects carry a fixed reason so the login card can explain why the
// user was sent there. Only allowlisted values are ever put in the URL.
// A share-target token must never reach a URL that goes to the server: keep
// it in this tab's sessionStorage through the login detour instead.
window.VMStripShareToken = function (target) {
  const m = /#quick-add-share=([0-9a-f]{32})$/.exec(String(target || ''));
  if (!m) return target;
  try { sessionStorage.setItem('vm_share_token', m[1]); } catch (e) { /* file:// */ }
  return String(target).slice(0, m.index) + '#quick-add-share';
};

window.VMLoginUrl = function (target, reason) {
  target = window.VMStripShareToken(target);
  const reasons = ['idle', 'apply'];
  const query = 'redirect=' + encodeURIComponent(target)
    + (reasons.indexOf(reason) !== -1 ? '&reason=' + reason : '');
  return window.VMRedirect((window.VM_BASE || './') + 'login/index.html?' + query);
};

// bfcache: a restored protected page must never show decrypted data after a
// lock in another tab or an idle timeout. Blank synchronously on pagehide so
// the snapshot itself holds no visible account data, then decide on pageshow.
(function () {
  const requiresAuth = (document.body && document.body.dataset.requiresAuth === 'true') ||
    (document.documentElement && document.documentElement.dataset.requiresAuth === 'true');
  if (!requiresAuth) return;

  const base = window.VM_BASE;

  function readSession(key) {
    try { return sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function readLocal(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function blank() {
    if (document.body) document.body.classList.add('vm-auth-blanked');
  }
  function unblank() {
    if (document.body) document.body.classList.remove('vm-auth-blanked');
  }

  window.addEventListener('pagehide', (event) => {
    if (event.persisted === true) blank();
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted !== true) {
      unblank();
      return;
    }
    let decision = 'redirect';
    try {
      const guard = window.VMSessionGuard;
      if (!guard || typeof guard.decide !== 'function') throw new Error('missing session guard');
      decision = guard.decide({
        persisted: true,
        requiresAuth: requiresAuth,
        hasSession: !!readSession('vm_session'),
        loggedIn: typeof Auth !== 'undefined' && Auth.isLoggedIn(),
        pageEpoch: readSession('vm_session_epoch'),
        currentEpoch: readLocal('vm_lock_epoch'),
        lastActivity: Number(readSession('vm_last_activity')),
        now: Date.now(),
        idleMs: typeof Auth !== 'undefined' ? Auth.IDLE_MS : NaN
      });
      if (decision !== 'none' && decision !== 'redirect') decision = 'redirect';
    } catch (e) {
      decision = 'redirect';
    }
    if (decision !== 'none') {
      blank();
      const target = location.pathname + location.search + location.hash;
      window.location.replace(window.VMLoginUrl(target, 'idle'));
      return;
    }
    unblank();
  });
})();

// Sample data for the demo profile (sign-in paused). Dates are relative to
// today so the demo always shows the last three months. Figures are made up.
window.VMSeedDemo = async function () {
  const pad = (n) => String(n).padStart(2, '0');
  const today = new Date();
  const day = (monthsBack, d) => {
    const dt = new Date(today.getFullYear(), today.getMonth() - monthsBack, 1);
    const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
    // In the current month, skip anything dated after today.
    if (monthsBack === 0 && d > today.getDate()) return null;
    return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(Math.min(d, last));
  };
  const bank = await DataProvider.saveAccount({ name: 'Salary account', type: 'bank', balance: 186500 });
  const card = await DataProvider.saveAccount({ name: 'Credit card', type: 'credit', balance: -23400 });
  await DataProvider.saveAccount({ name: 'Cash', type: 'cash', balance: 4200 });
  const tx = [];
  for (let m = 2; m >= 0; m -= 1) {
    tx.push({ accountId: bank.id, date: day(m, 1), type: 'income', amount: 120000, category: 'salary', note: 'Salary' });
    tx.push({ accountId: bank.id, date: day(m, 3), type: 'expense', amount: 28000, category: 'bills', note: 'Rent' });
    tx.push({ accountId: bank.id, date: day(m, 5), type: 'expense', amount: 3200, category: 'bills', note: 'Electricity' });
    tx.push({ accountId: card.id, date: day(m, 7), type: 'expense', amount: 649, category: 'entertainment', note: 'Streaming' });
    tx.push({ accountId: card.id, date: day(m, 7), type: 'expense', amount: 119, category: 'entertainment', note: 'Music' });
    tx.push({ accountId: card.id, date: day(m, 9), type: 'expense', amount: 6800 + m * 900, category: 'food', note: 'Groceries' });
    tx.push({ accountId: card.id, date: day(m, 14), type: 'expense', amount: 2400 + m * 300, category: 'food', note: 'Restaurants' });
    tx.push({ accountId: bank.id, date: day(m, 12), type: 'expense', amount: 3100, category: 'transport', note: 'Fuel' });
    tx.push({ accountId: card.id, date: day(m, 18), type: 'expense', amount: m === 1 ? 9800 : 2600, category: 'shopping', note: 'Shopping' });
    tx.push({ accountId: bank.id, date: day(m, 21), type: 'expense', amount: 1500, category: 'health', note: 'Pharmacy' });
  }
  for (const t of tx) {
    if (t.date) await DataProvider.saveTransaction(t);
  }
  const month = day(0, 1).slice(0, 7);
  await DataProvider.saveBudget({ month, limits: { food: 9000, shopping: 4000, entertainment: 1000, transport: 4000, bills: 32000, health: 2000 } });
  const target = new Date(today.getFullYear() + 3, today.getMonth(), 15);
  await DataProvider.saveGoal({
    name: 'House down payment', kind: 'target', targetAmount: 1500000, saved: 320000,
    monthlyContribution: 20000, targetDate: target.getFullYear() + '-' + pad(target.getMonth() + 1) + '-15'
  });
  const emergency = new Date(today.getFullYear() + 1, today.getMonth(), 15);
  await DataProvider.saveGoal({
    name: 'Emergency fund', kind: 'savings', targetAmount: 300000, saved: 150000,
    monthlyContribution: 8000, targetDate: emergency.getFullYear() + '-' + pad(emergency.getMonth() + 1) + '-15'
  });
  await DataProvider.saveLoan({
    kind: 'loan', name: 'Home loan', loanType: 'home', principal: 3650000,
    annualRate: 8.5, monthsRemaining: 216, monthlyEmi: 34500
  });
  await DataProvider.saveHolding({ name: 'Index fund SIP', type: 'equity', invested: 410000, currentValue: 468000 });
  await DataProvider.saveHolding({ name: 'PPF', type: 'ppf', invested: 250000, currentValue: 292000 });
  await window.VMSeedDemoPlan();
};

// The money snapshot (income, expenses, date of birth) that unlocks the Plan
// screen. Kept separate so demos seeded before it existed can be topped up.
window.VMSeedDemoPlan = async function () {
  if (!window.VMPlan || typeof window.VMPlan.saveBaseline !== 'function') return false;
  const existing = await DataProvider.listBaselineSnapshots().catch(() => []);
  if (existing && existing.length) return false;
  const dob = (new Date().getFullYear() - 34) + '-06-15';
  await window.VMPlan.saveBaseline({ income: 120000, period: 'monthly', dob, expenses: 52000 });
  return true;
};

// Fixes for demo profiles seeded by an earlier version of the demo data.
window.VMUpgradeDemo = async function () {
  const loans = await DataProvider.listLoans().catch(() => []);
  for (const loan of loans || []) {
    if (loan && loan.name === 'Home loan' && Number(loan.principal) === 4200000 && !loan.loanType) {
      await DataProvider.saveLoan(Object.assign({}, loan, { loanType: 'home', principal: 3650000 }));
    }
  }
  await window.VMSeedDemoPlan();
};

// AppReady resolves to false when the page is redirecting to the login screen,
// so protected pages can stop before touching data that isn't unlocked yet.
window.AppReady = (async function () {
  const base = window.VM_BASE;

  try {
    await Store.open();
    DataProvider.setProvider(new LocalProvider(Store, Auth, VMCrypto));
    await Auth.init();
    // Sign-in is paused: signed-in pages open the local demo profile instead
    // of redirecting to a login page that can't be used.
    const needsAuth = (document.body && document.body.dataset.requiresAuth === 'true') ||
      (document.documentElement && document.documentElement.dataset.requiresAuth === 'true');
    if (Auth.DEMO_MODE && needsAuth && !Auth.isLoggedIn()) {
      const demo = await Auth.startDemo();
      if (demo.fresh) {
        try { await window.VMSeedDemo(); } catch (seedErr) { console.error('Demo data could not be added:', seedErr); }
      }
    }
    if (Auth.DEMO_MODE && needsAuth && typeof Auth.isDemo === 'function' && Auth.isDemo()) {
      try { await window.VMUpgradeDemo(); } catch (upErr) { console.error('Demo data could not be updated:', upErr); }
    }
  } catch (e) {
    console.error('App init failed:', e);
    window.AppInitError = e;
  }

  // Global nav: brand on the left, primary destinations beside it, personal
  // controls on the right. A signed-in user sees Dashboard first, then
  // Accounts and Planner; everyone can use Planner without logging in.
  const navLinks = document.querySelector('.nav-links');
  if (navLinks) {
    let primary = navLinks.querySelector('.nav-primary');
    if (!primary) {
      primary = document.createElement('div');
      primary.className = 'nav-primary';
      navLinks.insertBefore(primary, navLinks.firstChild);
    }

    // Anonymous visitors get the public Tools link. Signed-in users get four
    // destinations — Home, Money, Accounts, Plan — and nothing else in the
    // primary row; calculators live in Plan, documents and backup in the
    // profile menu. On phones the same links become the bottom tab bar.
    const toolsLink = Array.from(navLinks.querySelectorAll('a')).find((a) => (
      a.textContent.trim() === 'Planner' || a.textContent.trim() === 'Tools' ||
      /tools\/index\.html$/.test(a.getAttribute('href') || '')
    ));
    if (Auth.isLoggedIn()) {
      if (toolsLink) toolsLink.remove();
      primary.classList.add('nav-primary--app');
      primary.setAttribute('aria-label', 'Main');
      const ICONS = {
        overview: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
        money: '<rect x="2.5" y="6" width="19" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.6"/><path d="M6 9.5h.01M18 15.5h.01"/>',
        records: '<path d="M4 6h16M4 12h16M4 18h10"/>',
        planning: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8"/>'
      };
      [
        { screen: 'overview', label: 'Home' },
        { screen: 'money', label: 'Money' },
        { screen: 'records', label: 'Accounts' },
        { screen: 'planning', label: 'Plan' }
      ].forEach((item) => {
        const a = document.createElement('a');
        a.href = base + 'dashboard/index.html#screen=' + item.screen;
        a.setAttribute('data-vm-nav', 'top');
        a.setAttribute('data-screen', item.screen);
        a.className = 'nav-dest';
        a.innerHTML = '<svg class="nav-dest-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
          + ICONS[item.screen] + '</svg><span class="nav-dest-label"></span>';
        a.querySelector('.nav-dest-label').textContent = item.label;
        primary.appendChild(a);
      });
      // Alerts are worked through on Money, so the count sits on that link.
      const moneyLink = primary.querySelector('a[data-screen="money"]');
      if (moneyLink) {
        const alertBadge = document.createElement('span');
        alertBadge.id = 'navAlertBadge';
        alertBadge.className = 'nav-alert-badge';
        alertBadge.setAttribute('aria-hidden', 'true');
        alertBadge.hidden = true;
        moneyLink.appendChild(alertBadge);
      }
      window.VMNavSync = function (screen) {
        primary.querySelectorAll('a[data-screen]').forEach((a) => {
          if (a.getAttribute('data-screen') === screen) a.setAttribute('aria-current', 'page');
          else a.removeAttribute('aria-current');
        });
      };
      const page = document.body && document.body.dataset.page;
      if (page === 'planner') window.VMNavSync('planning');
      else if (window.VMScreens && typeof window.VMScreens.current === 'function') window.VMNavSync(window.VMScreens.current());
    } else if (toolsLink) {
      toolsLink.textContent = 'Tools';
      toolsLink.href = base + 'tools/index.html';
      toolsLink.setAttribute('data-vm-nav', 'top');
      if (toolsLink.parentElement !== primary) primary.appendChild(toolsLink);
    }

    const controls = navLinks.querySelector('.nav-controls') || navLinks;

    // Remove any old auth nav/settings that might be left
    const oldAuth = navLinks.querySelector('.auth-nav');
    if (oldAuth) oldAuth.remove();
    const oldSettings = navLinks.querySelector('.nav-settings-btn');
    if (oldSettings) oldSettings.remove();

    // Helpers for submenus
    let openSubmenu = null;
    function closeAllSubmenus(exceptEl) {
      navLinks.querySelectorAll('.nav-submenu').forEach((sm) => {
        if (sm !== exceptEl) {
          sm.hidden = true;
          if ('inert' in sm) sm.inert = true;
          const t = sm.__toggleBtn;
          if (t) t.setAttribute('aria-expanded', 'false');
        }
      });
      if (openSubmenu && openSubmenu !== exceptEl) openSubmenu = null;
    }
    document.addEventListener('click', (e) => {
      const openOnes = Array.from(navLinks.querySelectorAll('.nav-submenu')).filter((sm) => !sm.hidden);
      if (openOnes.length) {
        const clickedInside = openOnes.some((sm) => sm.contains(e.target) || (sm.__toggleBtn && sm.__toggleBtn.contains(e.target)));
        if (!clickedInside) closeAllSubmenus(null);
      }
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openOnes = Array.from(navLinks.querySelectorAll('.nav-submenu')).filter((sm) => !sm.hidden);
        if (openOnes.length) {
          const sm = openOnes[0];
          closeAllSubmenus(null);
          if (sm.__toggleBtn) sm.__toggleBtn.focus();
        }
      }
    });

    function toggleSubmenu(sm, btn) {
      const isOpen = !sm.hidden;
      if (isOpen) {
        sm.hidden = true;
        if ('inert' in sm) sm.inert = true;
        btn.setAttribute('aria-expanded', 'false');
        openSubmenu = null;
        return;
      }
      closeAllSubmenus(null);
      sm.hidden = false;
      if ('inert' in sm) sm.inert = false;
      btn.setAttribute('aria-expanded', 'true');
      openSubmenu = sm;
    }

    if (!Auth.isLoggedIn()) {
      // Anonymous: keep settings gear button
      const settingsBtn = document.createElement('button');
      settingsBtn.type = 'button';
      settingsBtn.className = 'nav-settings-btn';
      settingsBtn.setAttribute('aria-label', 'Settings');
      settingsBtn.setAttribute('aria-haspopup', 'dialog');
      settingsBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.96 4.6 1.7 1.7 0 0 0 10 3.04V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.06A1.7 1.7 0 0 0 20.96 10H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z"/></svg>' +
        '<span class="nav-settings-label">Settings</span>';
      settingsBtn.addEventListener('click', () => openSettingsModal());
      controls.appendChild(settingsBtn);
      // Sign-in is currently disabled.

    } else {
      // Signed in: one profile menu; the destinations are plain links.
      const authLabel = (Auth.currentProfile && Auth.currentProfile.name) || 'Dashboard';
      const authIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>';

      // Profile (account) menu
      const profileBtn = document.createElement('button');
      profileBtn.type = 'button';
      profileBtn.className = 'auth-nav account-menu-trigger';
      profileBtn.setAttribute('aria-expanded', 'false');
      profileBtn.setAttribute('aria-controls', 'navMenuProfile');
      profileBtn.setAttribute('aria-label', authLabel + ' account menu');
      profileBtn.innerHTML = authIcon + '<span class="auth-nav-label"></span><svg class="nav-chevron" viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m1 1 4 4 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      profileBtn.querySelector('.auth-nav-label').textContent = authLabel;
      controls.appendChild(profileBtn);

      const profileMenu = document.createElement('div');
      profileMenu.className = 'account-menu nav-submenu';
      profileMenu.id = 'navMenuProfile';
      profileMenu.hidden = true;
      if ('inert' in profileMenu) profileMenu.inert = true;
      profileMenu.innerHTML = `
        <div class="nav-submenu-body">
          <a href="${base}dashboard/index.html#screen=vault" id="vmAcctVault">Documents &amp; backup</a>
          <a href="${base}dashboard/planner/index.html" id="vmAcctCalculators">Calculators</a>
          <div class="nav-submenu-sep" role="separator"></div>
          <button type="button" id="vmAcctSettings">Settings</button>
          <button type="button" id="vmAcctLogout">Log out</button>
        </div>
      `;
      profileMenu.__toggleBtn = profileBtn;
      profileBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleSubmenu(profileMenu, profileBtn);
      });
      profileMenu.addEventListener('click', (ev) => {
        const t = ev.target.closest('button, a');
        if (!t) return;
        profileMenu.hidden = true;
        if ('inert' in profileMenu) profileMenu.inert = true;
        profileBtn.setAttribute('aria-expanded', 'false');
      });
      profileMenu.querySelector('#vmAcctSettings').addEventListener('click', () => {
        openSettingsModal(profileBtn);
      });
      profileMenu.querySelector('#vmAcctLogout').addEventListener('click', async () => {
        try { await DataProvider.lock(); } catch (e) { /* ignore */ }
        window.location.href = base + 'login/index.html';
      });
      controls.appendChild(profileMenu);
    }
  }

  let settingsLastFocus = null;
  function openSettingsModal(returnFocusEl) {
    let overlay = document.getElementById('vmSettingsModal');
    if (!overlay) {
      const isLoggedIn = Auth.isLoggedIn();
      overlay = document.createElement('div');
      overlay.id = 'vmSettingsModal';
      overlay.className = 'vm-modal';
      overlay.hidden = true;
      overlay.innerHTML = `
        <div class="vm-modal-backdrop" data-settings-close aria-hidden="true"></div>
        <div class="vm-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="vmSettingsTitle" tabindex="-1">
          <div class="vm-modal-head">
            <h2 class="vm-modal-title" id="vmSettingsTitle">Settings</h2>
            <button type="button" class="vm-modal-close" id="vmSettingsClose" aria-label="Close settings">&times;</button>
          </div>
          <div class="vm-modal-body">
            <p class="section-label settings-group-label">Display</p>
            <div class="form-group">
              <label>Appearance</label>
              <div class="theme-toggle" role="group" aria-label="Theme" style="margin-top:8px">
                <button type="button" id="vmSetDark" aria-label="Dark mode" aria-pressed="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></svg>
                </button>
                <button type="button" id="vmSetLight" aria-label="Light mode" aria-pressed="false">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
                </button>
              </div>
            </div>
            <div class="form-group" id="vmCurrencyRow">
              <label for="vmSetCurrency">Display currency</label>
              <select id="vmSetCurrency" class="input">
                <option value="&#8377;">&#8377; INR</option>
                <option value="$">$ USD</option>
                <option value="&#163;">&#163; GBP</option>
                <option value="&#8364;">&#8364; EUR</option>
                <option value="&#165;">&#165; JPY</option>
                <option value="R$">R$ BRL</option>
              </select>
              <p class="opt-label">Calculator display currency. Saved records stay in INR.</p>
            </div>
            ${isLoggedIn ? `
            <hr style="border:none;border-top:1px solid var(--border);margin:18px 0">
            <p class="section-label settings-group-label">Profile</p>
            <div class="form-group">
              <label for="vmSetName">Profile name</label>
              <input type="text" id="vmSetName" class="input" autocomplete="name" placeholder="Your name">
            </div>
            <p class="opt-label">Your name is stored locally on this device and is visible when you sign in. Theme and currency apply immediately; Save stores the name.</p>
            <a class="outline" id="vmSnapshotLink" href="${base}dashboard/index.html#planSetup">Edit income, age and money snapshot</a>
            ` : ''}
            <div class="settings-discard" id="vmSettingsDiscard" hidden role="alertdialog" aria-labelledby="vmSettingsDiscardText">
              <p id="vmSettingsDiscardText">Discard your unsaved profile name change?</p>
              <div class="vm-confirm-actions">
                <button type="button" class="outline" id="vmDiscardKeep">Keep editing</button>
                <button type="button" class="calc-btn inline" id="vmDiscardConfirm">Discard changes</button>
              </div>
            </div>
            <p class="auth-note" id="vmSettingsMsg" role="status" aria-live="polite" style="min-height:1.2em;margin-top:12px"></p>
          </div>
          <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px">
            ${isLoggedIn ? '<button type="button" class="calc-btn" id="vmSetSave" disabled>Save</button>' : ''}
            <button type="button" class="outline" id="vmSetDone">Close</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      const close = () => {
        overlay.hidden = true;
        document.body.classList.remove('vm-modal-open');
        Array.from(document.body.children).forEach((el) => {
          if (el !== overlay && el.dataset.vmSettingsInert === '1') {
            el.inert = false;
            delete el.dataset.vmSettingsInert;
          }
        });
        resetDraft();
        if (settingsLastFocus && settingsLastFocus.focus) settingsLastFocus.focus();
      };

      // Unsaved profile-name edits are easy to lose to a stray Escape or
      // backdrop click, so closing asks first. The warning lives inside this
      // dialog (no native confirm, no second overlay) and Keep editing owns
      // focus because discarding is the destructive choice.
      const discardPanel = overlay.querySelector('#vmSettingsDiscard');
      const discardText = overlay.querySelector('#vmSettingsDiscardText');
      // Reassigned below for signed-in profiles; anonymous pages never have
      // unsaved name edits to warn about.
      let isDirty = () => false;
      let resetDraft = () => {};
      const requestClose = () => {
        if (overlay.hidden) return;
        if (isDirty()) {
          discardPanel.hidden = false;
          discardText.textContent = 'Discard your unsaved profile name change?';
          overlay.querySelector('#vmDiscardKeep').focus();
          return;
        }
        close();
      };
      const keepEditing = () => {
        discardPanel.hidden = true;
        const nameEl = overlay.querySelector('#vmSetName');
        if (nameEl) nameEl.focus();
      };
      overlay.querySelector('#vmDiscardKeep').addEventListener('click', keepEditing);
      overlay.querySelector('#vmDiscardConfirm').addEventListener('click', () => {
        discardPanel.hidden = true;
        close();
      });
      overlay.querySelector('[data-settings-close]').addEventListener('click', requestClose);
      overlay.querySelector('#vmSettingsClose').addEventListener('click', requestClose);
      overlay.querySelector('#vmSetDone').addEventListener('click', requestClose);
      const snapshotLink = overlay.querySelector('#vmSnapshotLink');
      if (snapshotLink) {
        snapshotLink.addEventListener('click', (event) => {
          event.preventDefault();
          close();
          const target = base + 'dashboard/index.html#planSetup';
          const url = new URL(target, window.location.href);
          if (window.location.pathname === url.pathname && window.location.hash === '#planSetup') {
            window.dispatchEvent(new Event('hashchange'));
          } else {
            window.location.href = target;
          }
        });
      }
      overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          if (!discardPanel.hidden) keepEditing();
          else requestClose();
          return;
        }
        if (event.key !== 'Tab') return;
        const nodes = Array.from(overlay.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])'))
          .filter((el) => el.offsetParent !== null);
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      });

      const dark = overlay.querySelector('#vmSetDark');
      const light = overlay.querySelector('#vmSetLight');
      const syncTheme = () => {
        const isDark = document.documentElement.dataset.theme === 'dark';
        dark.setAttribute('aria-pressed', String(isDark));
        light.setAttribute('aria-pressed', String(!isDark));
      };
      const setTheme = (theme) => {
        window.VMTheme.set(theme);
        syncTheme();
      };
      dark.addEventListener('click', () => setTheme('dark'));
      light.addEventListener('click', () => setTheme('light'));
      syncTheme();

      if (window.VittiCurrency && typeof window.VittiCurrency.bindSelect === 'function') {
        window.VittiCurrency.bindSelect(overlay.querySelector('#vmSetCurrency'));
      } else {
        overlay.querySelector('#vmCurrencyRow').hidden = true;
      }

      if (isLoggedIn) {
        const nameEl = overlay.querySelector('#vmSetName');
        if (Auth.currentProfile && Auth.currentProfile.name) nameEl.value = Auth.currentProfile.name;
        const msg = overlay.querySelector('#vmSettingsMsg');
        const saveBtn = overlay.querySelector('#vmSetSave');
        let savedName = (Auth.currentProfile && Auth.currentProfile.name) || '';
        isDirty = () => (nameEl.value || '').trim() !== savedName;
        const syncDirty = () => {
          saveBtn.disabled = !isDirty();
          if (saveBtn.disabled && msg.textContent === 'Saved.') msg.textContent = '';
        };
        nameEl.addEventListener('input', syncDirty);
        resetDraft = () => {
          nameEl.value = savedName;
          saveBtn.disabled = true;
          msg.textContent = '';
          discardPanel.hidden = true;
        };
        saveBtn.addEventListener('click', async () => {
          try {
            if (!Auth.isLoggedIn() || !Auth.currentProfileId) {
              msg.textContent = 'Please sign in again before saving.';
              return;
            }
            const name = (nameEl.value || '').trim();
            if (!name) { msg.textContent = 'Enter a name.'; return; }
            const profile = await Store.get('profiles', Auth.currentProfileId);
            if (!profile) { msg.textContent = 'Profile not found.'; return; }
            profile.name = name;
            await Store.put('profiles', profile);
            Auth.currentProfile = profile;
            savedName = name;
            const navLabel = document.querySelector('.nav-links .auth-nav-label');
            if (navLabel) navLabel.textContent = name;
            const authNav = document.querySelector('.nav-links .account-menu-trigger');
            if (authNav) authNav.setAttribute('aria-label', name + ' account menu');
            if (window.VMScreens && typeof window.VMScreens.setHeading === 'function') {
              window.VMScreens.setHeading(name);
            }
            saveBtn.disabled = true;
            msg.textContent = 'Saved.';
          } catch (e) {
            msg.textContent = 'Could not save. Try again.';
          }
        });
      }
    }
    settingsLastFocus = returnFocusEl || document.activeElement;
    Array.from(document.body.children).forEach((el) => {
      if (el !== overlay && !el.inert) { el.inert = true; el.dataset.vmSettingsInert = '1'; }
    });
    overlay.hidden = false;
    document.body.classList.add('vm-modal-open');
    overlay.querySelector('#vmSettingsDiscard').hidden = true;
    const nameEl = overlay.querySelector('#vmSetName');
    const elToFocus = nameEl || overlay.querySelector('#vmSetDark') ||
      overlay.querySelector('#vmSetCurrency') || overlay.querySelector('#vmSetDone');
    if (elToFocus) elToFocus.focus();
  }

  // Demo banner on signed-in pages while sign-in is paused.
  if (typeof Auth !== 'undefined' && Auth.isDemo && Auth.isDemo()) {
    const navEl = document.querySelector('nav');
    if (navEl && !document.querySelector('.vm-demo-banner')) {
      const banner = document.createElement('div');
      banner.className = 'vm-demo-banner';
      banner.setAttribute('role', 'note');
      banner.innerHTML = '<div class="container"><strong>Demo mode.</strong> You\'re looking at sample numbers stored only in this browser. Please don\'t enter your real finances.</div>';
      navEl.insertAdjacentElement('afterend', banner);
    }
  }

  // Auth gate for protected pages
  const requiresAuth = (document.body && document.body.dataset.requiresAuth === 'true') ||
    (document.documentElement && document.documentElement.dataset.requiresAuth === 'true');
  if (requiresAuth && !Auth.isLoggedIn()) {
    const target = window.location.pathname + window.location.search + window.location.hash;
    window.location.replace(window.VMLoginUrl(target));
    return false;
  }

  if (window.AppInitError) return 'error';
  return true;
})();
