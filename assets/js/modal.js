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
    const returnFocusOpt = Object.prototype.hasOwnProperty.call(opts, 'returnFocus') ? opts.returnFocus : undefined;
    current = {
      element,
      parent: element.parentNode,
      next: element.nextSibling,
      marker: document.createComment('vm-modal-slot'),
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null,
      scrollY: window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0,
      returnFocus: returnFocusOpt,
      // Where the trigger sat on screen. Content can change above it while the
      // dialog is open (a save can add an alert); closing returns the person to
      // the same visual spot rather than a stale pixel offset.
      anchor: lastFocus && lastFocus !== document.body && document.contains(lastFocus) ? lastFocus : null,
      anchorTop: lastFocus && lastFocus.getBoundingClientRect ? lastFocus.getBoundingClientRect().top : null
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
    const scrollY = typeof active.scrollY === 'number' ? active.scrollY : (window.scrollY || window.pageYOffset || 0);
    const returnFocusOpt = Object.prototype.hasOwnProperty.call(active, 'returnFocus') ? active.returnFocus : undefined;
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

    if (!silent && active.onClose) active.onClose();

    // Resolve focus target after onClose.
    let focusTarget = null;
    if (typeof returnFocusOpt === 'function') {
      try { focusTarget = returnFocusOpt(); } catch (e) { focusTarget = null; }
    } else if (returnFocusOpt && typeof returnFocusOpt === 'object' && returnFocusOpt.nodeType === 1) {
      focusTarget = returnFocusOpt;
    } else if (lastFocus && document.contains(lastFocus)) {
      focusTarget = lastFocus;
    }
    if (focusTarget && document.contains(focusTarget) && typeof focusTarget.focus === 'function') {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch (e) {
        try { focusTarget.focus(); } catch (e2) { /* ignore */ }
      }
    }
    lastFocus = null;
    // Instant: html has scroll-behavior:smooth, and an animated restore would
    // run on after (and undo) the place-keeping correction below.
    window.scrollTo({ top: scrollY, left: 0, behavior: 'instant' });
    const anchor = active.anchor;
    if (anchor && document.contains(anchor) && typeof active.anchorTop === 'number' && anchor.getClientRects().length) {
      holdPlace(anchor, active.anchorTop);
    }
  }

  // Keep the trigger at the same spot on screen while the save that just
  // closed the dialog finishes re-rendering (an alert or list can appear
  // above it a moment later). Stops at the first sign of the person scrolling
  // or after 1.5 s, so it never fights them.
  let releasePlace = null;
  function holdPlace(anchor, top) {
    if (releasePlace) releasePlace();
    const correct = () => {
      if (!document.contains(anchor) || !anchor.getClientRects().length) return;
      const drift = anchor.getBoundingClientRect().top - top;
      if (Math.abs(drift) > 1) window.scrollBy({ top: drift, behavior: 'instant' });
    };
    correct();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(correct);
    observer.observe(document.body);
    const stopEvents = ['wheel', 'touchstart', 'keydown', 'mousedown'];
    const release = () => {
      observer.disconnect();
      stopEvents.forEach((type) => window.removeEventListener(type, release, true));
      window.clearTimeout(timer);
      if (releasePlace === release) releasePlace = null;
    };
    const timer = window.setTimeout(release, 1500);
    stopEvents.forEach((type) => window.addEventListener(type, release, { capture: true, passive: true }));
    releasePlace = release;
  }

  function isOpen() { return !!(current && !overlay.hidden); }

  // Promise-based confirmation on the shared dialog, so destructive actions
  // never fall back to a native confirm() with unstyled, non-themeable UI.
  // Resolves true only on the explicit accept button. Cancel, Escape, the
  // close button and a backdrop click all resolve false. Focus starts on the
  // safe action unless the caller marks the prompt non-destructive.
  // `requireText: { label, value }` adds a typed gate (used for account
  // deletion, which also removes that account's transactions); accept stays
  // disabled until the text matches exactly.
  function confirmAction(options) {
    const opts = options || {};
    return new Promise((resolve) => {
      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };

      build();
      const panel = document.createElement('div');
      panel.className = 'vm-confirm';

      const message = document.createElement('p');
      message.className = 'vm-confirm-message';
      message.textContent = String(opts.message || 'Are you sure?');

      const actions = document.createElement('div');
      actions.className = 'vm-confirm-actions';

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'outline vm-confirm-cancel';
      cancel.textContent = opts.cancelLabel || 'Cancel';
      cancel.addEventListener('click', () => { settle(false); close(); });

      const accept = document.createElement('button');
      accept.type = 'button';
      accept.className = 'vm-confirm-accept' + (opts.danger === false ? '' : ' vm-confirm-danger');
      accept.textContent = opts.confirmLabel || 'Confirm';
      accept.addEventListener('click', () => { settle(true); close(); });

      actions.appendChild(cancel);
      actions.appendChild(accept);

      const gate = opts.requireText && typeof opts.requireText === 'object'
        ? opts.requireText : null;
      const requiredValue = gate ? String(gate.value == null ? '' : gate.value) : '';
      if (requiredValue) {
        const field = document.createElement('div');
        field.className = 'vm-confirm-field';

        const label = document.createElement('label');
        label.className = 'vm-confirm-label';
        label.setAttribute('for', 'vmConfirmText');
        label.textContent = gate.label || 'Type to confirm';

        const input = document.createElement('input');
        input.type = 'text';
        input.id = 'vmConfirmText';
        input.className = 'vm-confirm-input';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.setAttribute('aria-describedby', 'vmConfirmHint');

        const hint = document.createElement('p');
        hint.className = 'vm-confirm-hint';
        hint.id = 'vmConfirmHint';
        hint.textContent = 'Type ' + requiredValue + ' exactly. Cancel is safe.';

        accept.disabled = true;
        input.addEventListener('input', () => {
          accept.disabled = input.value.trim() !== requiredValue;
        });

        field.appendChild(label);
        field.appendChild(input);
        field.appendChild(hint);
        panel.appendChild(message);
        panel.appendChild(field);
        panel.appendChild(actions);
        document.body.appendChild(panel);

        open({
          title: opts.title || 'Are you sure?',
          element: panel,
          focus: '#vmConfirmText',
          onClose: () => {
            settle(false);
            if (panel.parentNode) panel.parentNode.removeChild(panel);
          }
        });
        return;
      }

      panel.appendChild(message);
      panel.appendChild(actions);
      document.body.appendChild(panel);

      open({
        title: opts.title || 'Are you sure?',
        element: panel,
        focus: opts.danger === false ? '.vm-confirm-accept' : '.vm-confirm-cancel',
        onClose: () => {
          settle(false);
          if (panel.parentNode) panel.parentNode.removeChild(panel);
        }
      });
    });
  }

  window.VMModal = { open, close, isOpen, confirm: confirmAction };
})();
