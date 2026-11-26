/* vitti — theme.js
   Light/dark toggle, shared by every page. Expects two buttons with
   ids #btn-dark and #btn-light in the nav (see base.css .theme-toggle).
   Loaded from <head> so the saved theme is on <html> before the first paint;
   the nav buttons are synced and wired once the DOM is ready. */
(function () {
  var root = document.documentElement;

  var saved = 'dark';
  try {
    saved = localStorage.getItem('vitti-theme') ||
      (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  } catch (e) {}

  function syncButtons(theme) {
    var dark = document.getElementById('btn-dark');
    var light = document.getElementById('btn-light');
    if (!dark || !light) return;
    dark.classList.toggle('active', theme === 'dark');
    light.classList.toggle('active', theme === 'light');
    dark.setAttribute('aria-pressed', String(theme === 'dark'));
    light.setAttribute('aria-pressed', String(theme === 'light'));
  }

  function apply(theme) {
    root.setAttribute('data-theme', theme);
    syncButtons(theme);
    try { localStorage.setItem('vitti-theme', theme); } catch (e) {}
  }

  // base.css suppresses transitions until this marker exists. Wait for the
  // document to finish loading so a saved light theme never animates from the
  // default dark tokens while the first paint is still in progress.
  function markReady() {
    if (root.hasAttribute('data-theme-ready')) return;
    var done = function () {
      requestAnimationFrame(function () { root.setAttribute('data-theme-ready', ''); });
    };
    if (document.readyState === 'complete') done();
    else window.addEventListener('load', done, { once: true });
  }

  // Apply immediately: from <head> the buttons do not exist yet, so this only
  // sets the tokens before any paint. initControls finishes the wiring later.
  apply(saved);
  markReady();

  function initControls() {
    var dark = document.getElementById('btn-dark');
    var light = document.getElementById('btn-light');
    if (!dark || !light || dark.getAttribute('data-vm-theme-wired') === '1') return;
    dark.setAttribute('data-vm-theme-wired', '1');
    syncButtons(root.getAttribute('data-theme') || 'dark');
    dark.addEventListener('click', function () { apply('dark'); });
    light.addEventListener('click', function () { apply('light'); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initControls);
  } else {
    initControls();
  }
})();
