// app.js — Shared init for all VittiMoney pages.
//
// VM_BASE is the site root, derived from this script's own URL. Pages live at
// different depths (index.html, login/, dashboard/, calculators/<tool>/), so
// every link to a top-level section must be built from this base — a bare
// "dashboard/index.html" would resolve to "/dashboard/dashboard/index.html".
// This also keeps links working from file:// and from a GitHub Pages subpath.
window.VM_BASE = (function () {
  try {
    const src = (document.currentScript && document.currentScript.src) || '';
    const m = src.match(/^(.*?)\/?assets\/js\/app\.js(?:[?#].*)?$/);
    if (m) return m[1] ? m[1].replace(/\/+$/, '') + '/' : '';
  } catch (e) { /* fall through */ }
  return '';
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

  // Update nav auth link
  const navLinks = document.querySelector('.nav-links');
  if (navLinks) {
    const old = navLinks.querySelector('.auth-nav');
    if (old) old.remove();
    const link = document.createElement('a');
    link.className = 'auth-nav';
    if (Auth.isLoggedIn()) {
      link.href = base + 'dashboard/index.html';
      link.title = 'Open your dashboard';
    } else {
      link.href = base + 'login/index.html';
      link.title = 'Log in or create a profile';
    }
    // The label is hidden on narrow screens, so the link keeps an icon and an
    // accessible name at every width. The name must match the visible label.
    link.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg><span class="auth-nav-label"></span>';
    const authLabel =
      (Auth.isLoggedIn() && Auth.currentProfile && Auth.currentProfile.name) || (Auth.isLoggedIn() ? 'Dashboard' : 'Login');
    link.querySelector('.auth-nav-label').textContent = authLabel;
    link.setAttribute('aria-label', authLabel);
    const controls = navLinks.querySelector('.nav-controls');
    if (controls) navLinks.insertBefore(link, controls);
    else navLinks.appendChild(link);
  }

  // Auth gate for protected pages
  const requiresAuth = (document.body && document.body.dataset.requiresAuth === 'true') ||
    (document.documentElement && document.documentElement.dataset.requiresAuth === 'true');
  if (requiresAuth && !Auth.isLoggedIn()) {
    const target = window.location.pathname + window.location.search;
    window.location.replace(base + 'login/index.html?redirect=' + encodeURIComponent(target));
    return false;
  }

  if (window.AppInitError) return 'error';
  return true;
})();
