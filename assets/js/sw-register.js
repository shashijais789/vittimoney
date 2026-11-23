// sw-register.js — one service worker registration snippet for every page.
// The URL is derived from this script's own src, so the same file works from
// the site root, one-level sections (about/, dashboard/, login/, tests/) and
// two-level calculator folders. This file lives in assets/js/, so two levels
// up is the site root where sw.js is served.
(function () {
  if (!('serviceWorker' in navigator) || !document.currentScript) return;
  var swUrl = new URL('../../sw.js', document.currentScript.src).href;
  navigator.serviceWorker.register(swUrl).catch(function () {});
})();
