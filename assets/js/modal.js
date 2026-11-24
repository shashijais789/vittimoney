// modal.js — shared accessible overlay for dashboard edit forms.
// The form elements stay in the document (same ids, same listeners); opening a
// modal temporarily moves the element into a dialog and restores it on close.
// Exposes window.VMModal.

(function () {
  'use strict';

  let overlay = null;
  let dialog = null;
  let titleEl = null;
  let closeBtn = null;
  let bodyEl = null;
  let current = null;
  let lastFocus = null;
  let inertTargets = [];

  const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

  // aria-modal alone does not stop keyboard focus from reaching the page
  // behind a dialog. Make every other body child inert while the modal is
  // open, and restore the exact prior state on close (including elements that
  // were already inert before we opened). The focus trap below is the fallback
  // for engines without inert support.
  function makeBackgroundInert() {
    inertTargets = Array.from(document.body.children)
      .filter((el) => el !== overlay)
      .map((el) => ({ el, wasInert: el.inert === true }));
    inertTargets.forEach(({ el }) => { el.inert = true; });
  }

  function restoreBackground() {
    for (const { el, wasInert } of inertTargets) {
      if (!wasInert) el.inert = false;
    }
    inertTargets = [];
  }

  function build() {
    if (overlay) return;

    overlay = document.createElement('div');
    overlay.className = 'vm-modal';
    overlay.hidden = true;

    const backdrop = document.createElement('div');
    backdrop.className = 'vm-modal-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.addEventListener('click', () => close());
    overlay.appendChild(backdrop);

    dialog = document.createElement('div');
    dialog.className = 'vm-modal-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'vmModalTitle');
    dialog.tabIndex = -1;

    const head = document.createElement('div');
    head.className = 'vm-modal-head';

    titleEl = document.createElement('h2');
    titleEl.className = 'vm-modal-title';
    titleEl.id = 'vmModalTitle';
    head.appendChild(titleEl);

    closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'vm-modal-close';
    closeBtn.setAttribute('aria-label', 'Close dialog');
    closeBtn.innerHTML = '<span aria-hidden="true">&times;</span>';
    closeBtn.addEventListener('click', () => close());
    head.appendChild(closeBtn);

    bodyEl = document.createElement('div');
    bodyEl.className = 'vm-modal-body';

    dialog.appendChild(head);
    dialog.appendChild(bodyEl);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    overlay.addEventListener('keydown', onKeydown);
  }

  function onKeydown(event) {
    if (!current) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const nodes = Array.from(dialog.querySelectorAll(FOCUSABLE))
      .filter((node) => node.offsetParent !== null || node === document.activeElement);
    if (!nodes.length) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function open(options) {
    const opts = options || {};
    if (!opts.element) return;
    build();
    if (current) close(true);

    lastFocus = document.activeElement;
    const element = opts.element;
    current = {
      element,
      parent: element.parentNode,
      next: element.nextSibling,
      marker: document.createComment('vm-modal-slot'),
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null
    };

    if (current.parent) current.parent.insertBefore(current.marker, element);
    titleEl.textContent = opts.title || 'Edit';
    element.hidden = false;
    element.style.display = '';
    bodyEl.appendChild(element);

    overlay.hidden = false;
    document.body.classList.add('vm-modal-open');
    dialog.scrollTop = 0;

    // Focus synchronously. Deferring to requestAnimationFrame can steal focus
    // after a fast user interaction (for example typing immediately after an
    // Edit click), which would send input into the wrong field.
    const preferred = opts.focus ? dialog.querySelector(opts.focus) : null;
    const first = preferred || dialog.querySelector(FOCUSABLE);
    (first || closeBtn).focus();

    // Only inert the background after focus has moved inside the dialog;
    // otherwise inert can drop focus to <body> during open.
    makeBackgroundInert();
  }

  function close(silent) {
    if (!current) return;
    const active = current;
    current = null;

    if (active.element.parentNode === bodyEl && active.parent) {
      active.parent.insertBefore(active.element, active.marker);
    }
    if (active.marker.parentNode) active.marker.parentNode.removeChild(active.marker);
    active.element.hidden = true;
    active.element.style.display = 'none';

    overlay.hidden = true;
    document.body.classList.remove('vm-modal-open');

    // Restore focusability before returning focus to the trigger.
    restoreBackground();

    if (lastFocus && document.contains(lastFocus) && typeof lastFocus.focus === 'function') {
      lastFocus.focus();
    }
    lastFocus = null;
    if (!silent && active.onClose) active.onClose();
  }

  function isOpen() { return !!(current && !overlay.hidden); }

  window.VMModal = { open, close, isOpen };
})();
