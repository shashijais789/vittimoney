/* vitti — theme.js
   Loaded from <head> so the saved theme is on <html> before the first paint.
   Appearance is changed from one place only: the Settings dialog, through
   window.VMTheme.set(). */
(function () {
  var root = document.documentElement;

  var saved = 'dark';
  try {
    saved = localStorage.getItem('vitti-theme') ||
      (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  } catch (e) {}

  function apply(theme) {
    root.setAttribute('data-theme', theme);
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

  apply(saved);
  markReady();

  window.VMTheme = {
    set: apply,
    get: function () { return root.getAttribute('data-theme') || 'dark'; }
  };
})();
