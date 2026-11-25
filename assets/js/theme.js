/* vitti — theme.js
   Light/dark toggle, shared by every page. Expects two buttons with
   ids #btn-dark and #btn-light in the nav (see base.css .theme-toggle). */
(function () {
  var root = document.documentElement;
  var btnDark = document.getElementById('btn-dark');
  var btnLight = document.getElementById('btn-light');
  if (!btnDark || !btnLight) return;

  function apply(theme) {
    root.setAttribute('data-theme', theme);
    btnDark.classList.toggle('active', theme === 'dark');
    btnLight.classList.toggle('active', theme === 'light');
    try { localStorage.setItem('vitti-theme', theme); } catch (e) {}
  }

  // base.css suppresses transitions until this marker exists. Wait for the
  // document to finish loading so a saved light theme never animates from the
  // default dark tokens while the first paint is still in progress.
  function markReady() {
    if (root.hasAttribute('data-theme-ready')) return;
    const done = function () {
      requestAnimationFrame(function () { root.setAttribute('data-theme-ready', ''); });
    };
    if (document.readyState === 'complete') done();
    else window.addEventListener('load', done, { once: true });
  }

  var saved = 'dark';
  try {
    saved = localStorage.getItem('vitti-theme') ||
      (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  } catch (e) {}
  apply(saved);
  markReady();

  btnDark.addEventListener('click', function () { apply('dark'); });
  btnLight.addEventListener('click', function () { apply('light'); });
})();
