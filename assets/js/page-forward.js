// page-forward.js — a page that moved. <body data-forward="target.html"
// data-forward-default="#hash"> sends the visitor on, carrying a section hash
// (#someSection) over so old deep links land on the same section.
(function () {
  'use strict';
  var body = document.body;
  var target = body && body.getAttribute('data-forward');
  if (!target) return;
  var hash = String(location.hash || '');
  var keep = /^#[A-Za-z][A-Za-z0-9_-]*$/.test(hash) || /^#tool=[a-z-]+$/.test(hash);
  location.replace(target + (keep ? hash : (body.getAttribute('data-forward-default') || '')));
})();
