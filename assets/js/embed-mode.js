// embed-mode.js — mark a calculator opened inside the Planner iframe so its
// own stylesheet can hide page chrome, and report its content height so the
// Planner can size the frame instead of trapping the user in a nested scroll.
// Loaded in <head> on calculator pages. No storage, network or analytics.
(function () {
  'use strict';
  if (new URLSearchParams(location.search).get('embed') !== '1') return;
  document.documentElement.dataset.embed = '1';
  function mark() { document.body.classList.add('vm-embed'); }
  if (document.body) mark();
  else document.addEventListener('DOMContentLoaded', mark, { once: true });

  if (window.parent === window) return;

  var lastHeight = 0;
  var frameRequested = false;

  // The content height, not the viewport height: resizing the iframe must not
  // feed back into its own measurement or the frame would grow forever.
  function measure() {
    var body = document.body;
    var root = document.documentElement;
    return Math.max(
      body ? body.scrollHeight : 0,
      body ? body.offsetHeight : 0,
      root ? root.scrollHeight : 0
    );
  }

  function postHeight() {
    frameRequested = false;
    var height = measure();
    if (!height || Math.abs(height - lastHeight) < 2) return;
    lastHeight = height;
    try {
      window.parent.postMessage(
        { type: 'vm:embed-height', source: 'vittimoney-calculator', height: height },
        '*'
      );
    } catch (error) {
      // A cross-origin or detached parent simply gets no height updates.
    }
  }

  function schedule() {
    if (frameRequested) return;
    frameRequested = true;
    window.requestAnimationFrame(postHeight);
  }

  if (typeof window.ResizeObserver === 'function') {
    var observer = new window.ResizeObserver(schedule);
    if (document.body) observer.observe(document.body);
    observer.observe(document.documentElement);
  }

  window.addEventListener('load', schedule);
  window.addEventListener('resize', schedule);
  document.addEventListener('DOMContentLoaded', schedule, { once: true });
  // Fonts and charts settle a frame or two after load.
  window.setTimeout(schedule, 250);
  window.setTimeout(schedule, 1000);
  schedule();
})();
