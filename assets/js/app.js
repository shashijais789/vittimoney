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
      window.location.replace(window.VMRedirect(base + 'login/index.html?redirect=' + encodeURIComponent(target)));
      return;
    }
    unblank();
  });
})();

// AppReady resolves to false when the page is redirecting to the login screen,
// so protected pages can stop before touching data that isn't unlocked yet.
window.AppReady = (async function () {
  const base = window.VM_BASE;

  try {
    await Store.open();
    DataProvider.setProvider(new LocalProvider(Store, Auth, VMCrypto));
    await Auth.init();
  } catch (e) {
    console.error('App init failed:', e);
    window.AppInitError = e;
  }

  // Update nav auth link and inject the planning menu
  const navLinks = document.querySelector('.nav-links');
  if (navLinks) {
    const oldPlan = navLinks.querySelector('.plan-nav');
    if (oldPlan) oldPlan.remove();

    const dashboardHref = (path) => {
      const target = base + path;
      if (Auth.isLoggedIn()) return target;
      return base + 'login/index.html?redirect=' + encodeURIComponent(target);
    };
    const plan = document.createElement('div');
    plan.className = 'plan-nav nav-dropdown';
    plan.innerHTML = `
      <button class="nav-dropdown-trigger" type="button" aria-label="Plan" aria-expanded="false" aria-controls="planMenu">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 19V9m5 10V5m5 14v-7m5 7V8"/></svg>
        <span class="plan-nav-label">Plan</span>
        <svg class="nav-dropdown-chevron" viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m1 1 4 4 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div class="nav-dropdown-menu" id="planMenu" hidden>
        <p class="nav-dropdown-group">Your dashboard</p>
        <a href="${dashboardHref('dashboard/index.html#overviewSection')}">Overview</a>
        <a href="${dashboardHref('dashboard/index.html#planSetup')}">Money snapshot</a>
        <a href="${dashboardHref('dashboard/index.html#planSummary')}">Income &amp; FIRE</a>
        <a href="${dashboardHref('dashboard/index.html#cashflowSection')}">Cash flow &amp; net worth</a>
        <a href="${dashboardHref('dashboard/index.html#budgetSection')}">Monthly budget</a>
        <a href="${dashboardHref('dashboard/index.html#spendingSection')}">Spending insights</a>
        <a href="${dashboardHref('dashboard/index.html#accountsSection')}">Accounts</a>
        <a href="${dashboardHref('dashboard/index.html#transactionsSection')}">Transactions</a>
        <a href="${dashboardHref('dashboard/index.html#goalsSection')}">Goals</a>
        <a href="${dashboardHref('dashboard/index.html#loansSection')}">Loans</a>
        <a href="${dashboardHref('dashboard/index.html#holdingsSection')}">Portfolio</a>
        ${Auth.isLoggedIn()
          ? `<a href="${base}dashboard/tools/index.html">My tools</a>
             <a href="${dashboardHref('dashboard/index.html#myToolsSection')}">Saved runs</a>`
          : ''}
        <p class="nav-dropdown-group">Calculators</p>
        <a href="${base}calculators/income-tax/index.html">Income tax</a>
        <a href="${base}calculators/sip-goal/index.html">SIP goal</a>
        <a href="${base}calculators/fire-number/index.html">FIRE number</a>
        <a href="${base}calculators/home-loan/index.html">Home loan</a>
        <a href="${base}calculators/index.html">All calculators</a>
      </div>
    `;
    // The Tools self-link is just "index.html", so match by label as well as
    // href. Without this, /tools/ appends Plan after the controls and it can
    // look like the menu vanished on narrow screens.
    const toolsLink = Array.from(navLinks.querySelectorAll('a')).find((a) => (
      a.textContent.trim() === 'Tools' || /tools\/index\.html$/.test(a.getAttribute('href') || '')
    ));
    if (toolsLink && toolsLink.nextSibling) navLinks.insertBefore(plan, toolsLink.nextSibling);
    else navLinks.appendChild(plan);

    const trigger = plan.querySelector('.nav-dropdown-trigger');
    const menu = plan.querySelector('.nav-dropdown-menu');
    // Keep the Plan dropdown and the dashboard overlay mutually exclusive.
    let closePlanMenu = () => {};
    let closeAccountNav = () => {};
    const setOpen = (open) => {
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
    };
    closePlanMenu = () => setOpen(false);
    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      closeAccountNav();
      setOpen(menu.hidden);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !menu.hidden) {
        setOpen(false);
        trigger.focus();
      }
    });
    document.addEventListener('click', (event) => {
      if (!plan.contains(event.target)) setOpen(false);
    });
    menu.addEventListener('click', (event) => {
      if (event.target.closest('a')) setOpen(false);
    });

    const old = navLinks.querySelector('.auth-nav');
    if (old) old.remove();

    // The shared icon is identical for the plain link and the dashboard
    // disclosure button, so the nav looks the same on every page.
    const authIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>';
    const authLabel =
      (Auth.isLoggedIn() && Auth.currentProfile && Auth.currentProfile.name) || (Auth.isLoggedIn() ? 'Dashboard' : 'Login');
    const host = document.getElementById('dashboardNavHost');
    const accountNavReady = Auth.isLoggedIn() &&
      document.body && document.body.dataset.dashboardNav === 'true' &&
      host && !document.getElementById('accountNavMenu');

    let link;
    if (accountNavReady) {
      const topNav = document.querySelector('body > nav');
      if (topNav) {
        const menu = document.createElement('div');
        menu.className = 'account-nav';
        menu.id = 'accountNavMenu';
        menu.hidden = true;
        menu.innerHTML = `
          <div class="account-nav-head">
            <p class="account-nav-title">Dashboard navigation</p>
            <button type="button" class="account-nav-close" aria-label="Close dashboard navigation">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
          </div>
          <div class="account-nav-body"></div>
        `;
        topNav.appendChild(menu);

        // Move the authored view tabs and section index, not clones: their
        // listeners and ids must survive the move into the overlay.
        const menuBody = menu.querySelector('.account-nav-body');
        Array.from(host.children).forEach((node) => menuBody.appendChild(node));
        host.remove();

        link = document.createElement('button');
        link.type = 'button';
        link.className = 'auth-nav account-nav-trigger';
        link.setAttribute('aria-controls', menu.id);
        link.setAttribute('aria-expanded', 'false');
        link.setAttribute('aria-label', authLabel + ' dashboard navigation');
        link.innerHTML = authIcon +
          '<span class="auth-nav-label"></span>' +
          '<svg class="account-nav-chevron" viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m1 1 4 4 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        link.querySelector('.auth-nav-label').textContent = authLabel;

        const setOpen = (open) => {
          if (open) closePlanMenu();
          menu.hidden = !open;
          if ('inert' in menu) menu.inert = !open;
          link.setAttribute('aria-expanded', String(open));
        };
        closeAccountNav = () => setOpen(false);
        setOpen(false);
        link.addEventListener('click', (event) => {
          event.stopPropagation();
          setOpen(menu.hidden);
        });
        document.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' && !menu.hidden) {
            setOpen(false);
            link.focus();
          }
        });
        // Capture phase: clicking the Plan trigger (which stops propagation)
        // must still count as an outside click for this disclosure.
        document.addEventListener('click', (event) => {
          if (!menu.hidden && !menu.contains(event.target) && !link.contains(event.target)) setOpen(false);
        }, true);
        menu.addEventListener('click', (event) => {
          if (!event.target.closest('a, button')) return;
          setOpen(false);
          link.focus({ preventScroll: true });
        });
      }
    }
    if (!link) {
      link = document.createElement('a');
      if (Auth.isLoggedIn()) {
        link.href = base + 'dashboard/index.html';
        link.title = 'Open your dashboard';
      } else {
        link.href = base + 'login/index.html';
        link.title = 'Log in or create a profile';
      }
      // The label is hidden on narrow screens, so the link keeps an icon and an
      // accessible name at every width. The name must match the visible label.
      link.innerHTML = authIcon + '<span class="auth-nav-label"></span>';
      link.querySelector('.auth-nav-label').textContent = authLabel;
      link.setAttribute('aria-label', authLabel);
    }
    const controls = navLinks.querySelector('.nav-controls');
    if (controls) navLinks.insertBefore(link, controls);
    else navLinks.appendChild(link);
  }

  // Auth gate for protected pages
  const requiresAuth = (document.body && document.body.dataset.requiresAuth === 'true') ||
    (document.documentElement && document.documentElement.dataset.requiresAuth === 'true');
  if (requiresAuth && !Auth.isLoggedIn()) {
    const target = window.location.pathname + window.location.search + window.location.hash;
    window.location.replace(base + 'login/index.html?redirect=' + encodeURIComponent(target));
    return false;
  }

  if (window.AppInitError) return 'error';
  return true;
})();
