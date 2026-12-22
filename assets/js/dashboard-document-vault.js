(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function localIso(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  // Strict YYYY-MM-DD in, short local date out. The stored/input value stays ISO.
  function formatDate(iso) {
    const raw = String(iso == null ? '' : iso);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const d = new Date(raw + 'T00:00:00');
    if (isNaN(d.getTime())) return raw;
    try {
      return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) {
      return raw;
    }
  }

  // Native confirm() text only: collapse C0/C1 controls and whitespace so a
  // stored title cannot inject line breaks, then cap the length.
  function confirmLabel(value) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
  }

  const DOC_TYPE_LABELS = {
    identity: 'Identity', insurance: 'Insurance', investment: 'Investment',
    property: 'Property', legal: 'Legal', health: 'Health', other: 'Other'
  };

  let vaultRecords = [];
  let editingId = null;

  async function refresh() {
    const listEl = $('vaultList');
    const summaryEl = $('vaultSummary');
    const errEl = $('documentVaultError');
    if (!listEl || !summaryEl) return;
    try {
      if (errEl) errEl.textContent = '';
      const all = await DataProvider.listDocuments({ kind: 'vault' });
      vaultRecords = (Array.isArray(all) ? all : []).filter(function (d) {
        return d && d.kind === 'vault' && typeof d.id === 'string' && d.id.trim() !== '';
      });
      const today = localIso(new Date());
      const out = window.VMDocumentReminders.summarize(vaultRecords, { today: today });
      const s = out.summary || { total: 0, expired: 0, today: 0, soon: 0, upcoming: 0, noExpiry: 0 };
      if (!s.total) {
        summaryEl.textContent = '';
      } else {
        let summaryText = s.total + (s.total === 1 ? ' document' : ' documents');
        if (s.expired > 0) summaryText += ' · ' + s.expired + ' expired';
        if (s.today > 0) summaryText += ' · ' + s.today + ' due today';
        if (s.soon > 0) summaryText += ' · ' + s.soon + ' due soon';
        if (s.upcoming > 0) summaryText += ' · ' + s.upcoming + ' upcoming';
        if (s.noExpiry > 0) summaryText += ' · ' + s.noExpiry + ' without expiry';
        if (out.items && out.items.length < s.total) {
          summaryText += ' · showing first ' + out.items.length + ' of ' + s.total;
        }
        summaryEl.textContent = summaryText;
      }

      if (!out.items || !out.items.length) {
        listEl.innerHTML = '<li class="empty-state">No documents yet. Add one to track expiry dates on this device.</li>';
        return;
      }
      // Only id + profileId are queryable, so match decrypted records by their
      // trimmed id: a stored id with padding must keep its note/reminder meta.
      const byId = {};
      vaultRecords.forEach(function (r) { byId[String(r.id).trim()] = r; });
      listEl.innerHTML = out.items.map(function (item) {
        const raw = byId[String(item.id).trim()] || {};
        const typeLabel = DOC_TYPE_LABELS[item.docType] || 'Other';
        const ref = item.reference ? ' · No. ' + escapeHtml(item.reference) : '';
        const exp = item.expiryDate ? ' · Expires ' + escapeHtml(formatDate(item.expiryDate)) : '';
        const rawRemind = Number(raw.remindDays);
        const remind = (rawRemind === 7 || rawRemind === 60 || rawRemind === 90) ? rawRemind : 30;
        const remindText = item.expiryDate ? ' · Due-soon window: ' + remind + ' days' : '';
        const note = raw.note ? String(raw.note).trim() : '';
        const noteHtml = note ? '<p class="vault-item-note">' + escapeHtml(note) + '</p>' : '';
        const safeTitle = escapeHtml(item.title);
        return '<li class="vault-item">' +
          '<div class="vault-item-main">' +
            '<div class="vault-item-head">' +
              '<p class="vault-item-title">' + safeTitle + '</p>' +
              '<p class="vault-status" data-status="' + escapeHtml(item.status) + '">' + escapeHtml(item.label) + '</p>' +
            '</div>' +
            '<p class="vault-item-meta">' + escapeHtml(typeLabel) + ref + exp + remindText + '</p>' +
            noteHtml +
          '</div>' +
          '<div class="vault-item-actions">' +
            '<button type="button" class="row-action sm" data-edit-vault="' + escapeHtml(item.id) + '" aria-label="Edit ' + safeTitle + '">Edit</button>' +
            '<button type="button" class="danger sm" data-delete-vault="' + escapeHtml(item.id) + '" aria-label="Delete ' + safeTitle + '">Delete</button>' +
          '</div>' +
        '</li>';
      }).join('');

      listEl.querySelectorAll('[data-edit-vault]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const id = btn.getAttribute('data-edit-vault');
          const rec = vaultRecords.find(function (r) { return String(r.id).trim() === id; });
          if (rec) openEdit(rec, btn);
        });
      });
      listEl.querySelectorAll('[data-delete-vault]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          const id = btn.getAttribute('data-delete-vault');
          if (!id) return;
          const rec = vaultRecords.find(function (r) { return String(r.id).trim() === id; });
          const label = confirmLabel(rec && rec.title);
          const confirmText = label ? '"' + label + '"' : 'this document';
          // Work out the focus fallback before the row is removed: next row's
          // Delete, else the previous row's Delete, else the add button.
          const deleteButtons = Array.from(listEl.querySelectorAll('[data-delete-vault]'));
          const index = deleteButtons.indexOf(btn);
          const nextKey = index >= 0 && deleteButtons[index + 1]
            ? deleteButtons[index + 1].getAttribute('data-delete-vault') : null;
          const prevKey = index > 0 ? deleteButtons[index - 1].getAttribute('data-delete-vault') : null;
          const ok = window.VMModal
            ? await window.VMModal.confirm({ title: 'Delete document', message: 'Delete ' + confirmText + ' from this device?', confirmLabel: 'Delete', danger: true })
            : window.confirm('Delete ' + confirmText + ' from this device?');
          if (!ok) return;
          try {
            await DataProvider.deleteDocument(rec ? rec.id : id);
            await refresh();
            const focusTarget = deleteKeyMatches(nextKey) || deleteKeyMatches(prevKey) || $('addVaultBtn');
            if (focusTarget && typeof focusTarget.focus === 'function') {
              try { focusTarget.focus({ preventScroll: true }); } catch (e) { focusTarget.focus(); }
            }
          } catch (e) {
            if (errEl) errEl.textContent = (e && e.message) ? e.message : 'Could not delete document.';
          }
        });
      });
    } catch (e) {
      // Neutral failure once; #documentVaultError stays for action errors.
      summaryEl.textContent = 'Could not load document reminders.';
    }
  }

  function deleteKeyMatches(key) {
    if (!key) return null;
    const buttons = document.querySelectorAll('[data-delete-vault]');
    for (let i = 0; i < buttons.length; i += 1) {
      if (buttons[i].getAttribute('data-delete-vault') === key) return buttons[i];
    }
    return null;
  }

  function setFormVisible(show, returnFocus) {
    const form = $('documentVaultForm');
    if (!form) return;
    if (show) {
      window.VMModal.open({
        title: $('vaultFormTitle') ? $('vaultFormTitle').textContent : 'Document',
        element: form,
        focus: '#vaultTitle',
        returnFocus: returnFocus,
        onClose: hideForm
      });
    } else if (window.VMModal.isOpen()) {
      window.VMModal.close(true);
    }
  }

  function hideForm() {
    editingId = null;
    const form = $('documentVaultForm');
    if (form) form.reset();
    const titleEl = $('vaultFormTitle');
    if (titleEl) titleEl.textContent = 'New document';
    const errEl = $('vaultFormError');
    if (errEl) errEl.textContent = '';
    ['vaultTitle', 'vaultExpiry'].forEach(function (id) {
      const field = $(id);
      if (field) {
        field.removeAttribute('aria-invalid');
        if (field.getAttribute('aria-describedby') === 'vaultFormError') {
          field.removeAttribute('aria-describedby');
        }
      }
    });
    setFormVisible(false);
  }

  function openAdd() {
    editingId = null;
    const titleEl = $('vaultFormTitle');
    if (titleEl) titleEl.textContent = 'New document';
    const form = $('documentVaultForm');
    if (form) form.reset();
    const remEl = $('vaultReminder');
    if (remEl) remEl.value = '30';
    const errEl = $('vaultFormError');
    if (errEl) errEl.textContent = '';
    setFormVisible(true, $('addVaultBtn'));
  }

  function openEdit(rec, trigger) {
    editingId = rec.id;
    const titleEl = $('vaultFormTitle');
    if (titleEl) titleEl.textContent = 'Edit document';
    $('vaultTitle').value = rec.title || '';
    $('vaultType').value = DOC_TYPE_LABELS[rec.docType] ? rec.docType : 'other';
    $('vaultReference').value = rec.reference || '';
    $('vaultExpiry').value = rec.expiryDate || '';
    const rd = Number(rec.remindDays);
    $('vaultReminder').value = (rd === 7 || rd === 60 || rd === 90) ? String(rd) : '30';
    $('vaultNote').value = rec.note || '';
    const errEl = $('vaultFormError');
    if (errEl) errEl.textContent = '';

    const id = rec.id;
    const returnFocus = function () {
      const btn = Array.from(document.querySelectorAll('[data-edit-vault]'))
        .find(function (b) { return b.getAttribute('data-edit-vault') === id; });
      return btn || $('addVaultBtn');
    };
    setFormVisible(true, returnFocus);
  }

  async function init() {
    const ready = await window.AppReady;
    if (ready !== true) return;
    const form = $('documentVaultForm');
    const addBtn = $('addVaultBtn');
    if (!form || !addBtn) return;

    addBtn.addEventListener('click', function () { openAdd(); });
    const cancelBtn = $('cancelVaultBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', hideForm);
    ['vaultTitle', 'vaultExpiry'].forEach(function (id) {
      const field = $(id);
      if (!field) return;
      field.addEventListener('input', function () {
        field.removeAttribute('aria-invalid');
        if (field.getAttribute('aria-describedby') === 'vaultFormError') {
          field.removeAttribute('aria-describedby');
        }
        const errEl = $('vaultFormError');
        if (errEl) errEl.textContent = '';
      });
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      const title = String($('vaultTitle').value || '').trim();
      const docType = $('vaultType').value || 'other';
      const reference = String($('vaultReference').value || '').trim();
      const expiryDateRaw = String($('vaultExpiry').value || '').trim();
      const remindDays = Number($('vaultReminder').value) || 30;
      const note = String($('vaultNote').value || '').trim();
      const errEl = $('vaultFormError');
      if (errEl) errEl.textContent = '';
      const titleInput = $('vaultTitle');
      const expiryInput = $('vaultExpiry');
      if (titleInput) titleInput.removeAttribute('aria-invalid');
      if (expiryInput) expiryInput.removeAttribute('aria-invalid');

      if (!title) {
        if (errEl) errEl.textContent = 'Please enter a document name.';
        if (titleInput) {
          titleInput.setAttribute('aria-invalid', 'true');
          titleInput.setAttribute('aria-describedby', 'vaultFormError');
          titleInput.focus();
        }
        return;
      }
      if (expiryDateRaw && !window.VMDocumentReminders.isValidDay(expiryDateRaw)) {
        if (errEl) errEl.textContent = 'Enter a valid expiry date or leave it empty.';
        if (expiryInput) {
          expiryInput.setAttribute('aria-invalid', 'true');
          expiryInput.setAttribute('aria-describedby', 'vaultFormError');
          expiryInput.focus();
        }
        return;
      }
      const record = {
        kind: 'vault',
        title: title.slice(0, 120),
        docType: docType,
        reference: reference.slice(0, 80),
        expiryDate: expiryDateRaw,
        remindDays: (remindDays === 7 || remindDays === 60 || remindDays === 90) ? remindDays : 30,
        note: note.slice(0, 240)
      };
      if (editingId) record.id = editingId;
      const saveBtn = $('saveVaultBtn');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }
      try {
        await DataProvider.saveDocument(record);
        await refresh();
        // Close the modal after the list is current so VMModal restores focus
        // to the freshly rendered trigger. No change event here: it would run a
        // second refresh and drop focus from the edit button it just restored.
        hideForm();
      } catch (e) {
        if (errEl) errEl.textContent = (e && e.message) ? e.message : 'Could not save document.';
      } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save'; }
      }
    });

    document.addEventListener('vm:vault-changed', function () { refresh(); });
    // Backup import rewrites every record: refresh the list, but skip while the
    // form modal (or a row action) holds focus so the rerender cannot drop it.
    document.addEventListener('vm:external-change', function () {
      if (window.VMModal && typeof window.VMModal.isOpen === 'function' && window.VMModal.isOpen()) return;
      const active = document.activeElement;
      const listEl = $('vaultList');
      if (active && listEl && listEl.contains(active)) return;
      refresh();
    });
    document.addEventListener('vmscreenschange', function (e) {
      const screen = e && e.detail && e.detail.screen;
      if (screen === 'vault' || screen === 'all') refresh();
    });

    await refresh();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
