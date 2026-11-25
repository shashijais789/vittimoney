// dashboard-holdings.js — encrypted investment holdings for the dashboard.
// Records live in the existing DataProvider `holdings` store. The pure helpers
// are exposed on window.VMHoldingMath for tests. Holding types deliberately
// include epf/ppf/nps/elss so finance.allocation() can detect tax savers.

(function () {
  'use strict';

  const TYPES = [
    { key: 'equity', label: 'Equity & funds', color: 'var(--chart-1)' },
    { key: 'debt', label: 'Debt & deposits', color: 'var(--chart-2)' },
    { key: 'elss', label: 'ELSS', color: 'var(--chart-3)' },
    { key: 'epf', label: 'EPF / PF', color: 'var(--chart-4)' },
    { key: 'ppf', label: 'PPF', color: 'var(--chart-5)' },
    { key: 'nps', label: 'NPS', color: 'var(--chart-6)' },
    { key: 'gold', label: 'Gold', color: 'var(--chart-7)' },
    { key: 'cash', label: 'Cash', color: 'var(--chart-7)' },
    { key: 'other', label: 'Other', color: 'var(--chart-7)' }
  ];
  const META = Object.fromEntries(TYPES.map((type) => [type.key, type]));
  const TAX_SAVING = new Set(['epf', 'ppf', 'nps', 'elss']);

  function typeMeta(type) {
    return META[type] || { key: 'other', label: 'Other', color: 'var(--chart-7)' };
  }

  function number(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function gainFor(holding) {
    const invested = number(holding && holding.invested);
    const currentValue = number(holding && holding.currentValue);
    const gain = currentValue - invested;
    return { gain, pct: invested > 0 ? Math.round((gain / invested) * 100) : null };
  }

  function summary(holdings) {
    const items = Array.isArray(holdings) ? holdings : [];
    const byType = {};
    let invested = 0;
    let currentValue = 0;
    let taxSavingValue = 0;
    let taxSavingCount = 0;
    for (const holding of items) {
      const cost = number(holding.invested);
      const value = number(holding.currentValue);
      const type = META[holding.type] ? holding.type : 'other';
      invested += cost;
      currentValue += value;
      byType[type] = (byType[type] || 0) + value;
      if (TAX_SAVING.has(type)) {
        taxSavingValue += value;
        taxSavingCount += 1;
      }
    }
    const allocation = Object.entries(byType)
      .filter(([, value]) => value > 0)
      .map(([type, value]) => ({
        type,
        label: typeMeta(type).label,
        color: typeMeta(type).color,
        value,
        pct: currentValue > 0 ? Math.round((value / currentValue) * 100) : 0
      }))
      .sort((a, b) => b.value - a.value);
    const ranked = items.slice().sort((a, b) => number(b.currentValue) - number(a.currentValue));
    const gain = currentValue - invested;
    return {
      count: items.length,
      invested,
      currentValue,
      gain,
      gainPct: invested > 0 ? Math.round((gain / invested) * 100) : null,
      allocation,
      taxSavingValue,
      taxSavingCount,
      topHolding: ranked.length ? ranked[0] : null
    };
  }

  window.VMHoldingMath = { TYPES, TAX_SAVING, typeMeta, number, gainFor, summary };

  (async function init() {
    const ready = window.AppReady ? await window.AppReady : false;
    if (ready !== true || !document.getElementById('holdingList')) return;

    let holdings = [];
    let editingId = null;

    function $(id) { return document.getElementById(id); }
    function symbol() { return window.VittiCurrency ? window.VittiCurrency.symbol : '₹'; }
    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
      ));
    }
    function money(value) {
      if (window.VittiCurrency) return window.VittiCurrency.formatINR(value);
      const n = Number(value) || 0;
      const abs = Math.abs(n);
      const [whole, decimals] = abs.toFixed(2).split('.');
      const last3 = whole.slice(-3);
      const rest = whole.slice(0, -3);
      const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
      return (n < 0 ? '−' : '') + symbol() + grouped + '.' + decimals;
    }
    function signedMoney(value) {
      const n = Number(value) || 0;
      return (n > 0 ? '+' : '') + money(n);
    }

    function setFormVisible(show) {
      $('addHoldingBtn').setAttribute('aria-expanded', String(show));
      if (show) {
        window.VMModal.open({
          title: $('holdingFormTitle').textContent,
          element: $('holdingForm'),
          focus: '#holdingName',
          onClose: hideForm
        });
      } else if (window.VMModal.isOpen()) {
        window.VMModal.close(true);
      }
    }

    async function load() {
      holdings = await DataProvider.listHoldings();
      render();
    }

    // Show every investment option, including the ones with ₹0 invested, so
    // the section is an actionable list rather than an illustrative projection.
    function renderInvestmentTypes() {
      const el = $('investmentTypeList');
      if (!el) return;
      const totals = Object.fromEntries(TYPES.map((type) => [type.key, { invested: 0, value: 0, count: 0 }]));
      holdings.forEach((holding) => {
        const key = TYPES.some((type) => type.key === holding.type) ? holding.type : 'other';
        totals[key].invested += number(holding.invested);
        totals[key].value += number(holding.currentValue);
        totals[key].count += 1;
      });
      const ordered = TYPES.slice().sort((a, b) => {
        const aFunded = totals[a.key].value > 0;
        const bFunded = totals[b.key].value > 0;
        if (aFunded !== bFunded) return aFunded ? -1 : 1;
        if (aFunded) return totals[b.key].value - totals[a.key].value;
        return TYPES.indexOf(a) - TYPES.indexOf(b);
      });
      el.innerHTML = ordered.map((type) => {
        const total = totals[type.key];
        return `<div class="investment-type-row">
          <span class="investment-type-dot" style="background:${type.color}" aria-hidden="true"></span>
          <div class="investment-type-main">
            <strong>${escapeHtml(type.label)}</strong>
            <span>${total.count ? total.count + (total.count === 1 ? ' holding' : ' holdings') : 'Nothing invested yet'}</span>
          </div>
          <div class="investment-type-figures">
            <span class="investment-type-label">Invested</span>
            <strong>${escapeHtml(money(total.invested))}</strong>
          </div>
          <div class="investment-type-figures">
            <span class="investment-type-label">Current</span>
            <strong>${escapeHtml(money(total.value))}</strong>
          </div>
          <a class="investment-type-add" href="add/index.html?type=${encodeURIComponent(type.key)}" aria-label="Add ${escapeHtml(type.label)}">+</a>
        </div>`;
      }).join('');
    }

    function render() {
      document.querySelectorAll('#holdingForm [data-suffix]').forEach((el) => { el.dataset.suffix = symbol(); });
      const info = summary(holdings);
      renderInvestmentTypes();
      $('holdingCount').textContent = info.count + (info.count === 1 ? ' holding' : ' holdings');
      $('holdingValue').textContent = money(info.currentValue);
      $('holdingInvested').textContent = money(info.invested);
      const gain = $('holdingGain');
      gain.textContent = signedMoney(info.gain) + (info.gainPct === null ? '' : ' (' + (info.gainPct > 0 ? '+' : '') + info.gainPct + '%)');
      gain.className = 'dash-mini-val ' + (info.gain > 0 ? 'positive' : (info.gain < 0 ? 'negative' : ''));
      $('holdingTaxSaving').textContent = info.taxSavingCount
        ? money(info.taxSavingValue) + ' · ' + info.taxSavingCount + (info.taxSavingCount === 1 ? ' instrument' : ' instruments')
        : 'None yet';

      const mix = $('holdingMix');
      if (!info.allocation.length) {
        mix.innerHTML = '<p class="empty-state">Add a holding to see your allocation.</p>';
      } else {
        mix.innerHTML = '<div class="allocation-bar" role="img" aria-label="Portfolio allocation by value: ' +
          escapeHtml(info.allocation.map((a) => a.label + ' ' + a.pct + ' percent').join(', ')) + '">' +
          info.allocation.map((a) => '<i style="width:' + a.pct + '%;background:' + a.color + '"></i>').join('') +
          '</div><div class="allocation-legend">' + info.allocation.map((a) =>
            '<div class="legend-row"><span class="legend-dot" style="background:' + a.color + '" aria-hidden="true"></span>' +
            '<span class="legend-label">' + escapeHtml(a.label) + '</span>' +
            '<span class="legend-amount">' + escapeHtml(money(a.value)) + '</span>' +
            '<span class="legend-pct">' + a.pct + '%</span></div>'
          ).join('') + '</div>';
      }

      const list = $('holdingList');
      if (!holdings.length) {
        list.innerHTML = '<p class="empty-state">No holdings yet. Add your first investment to track gains and allocation.</p>';
        return;
      }
      list.innerHTML = holdings.slice().sort((a, b) => number(b.currentValue) - number(a.currentValue)).map((holding) => {
        const meta = typeMeta(holding.type);
        const change = gainFor(holding);
        const badge = TAX_SAVING.has(holding.type) ? ' tax-saver' : '';
        const note = holding.note ? '<div class="holding-sub">' + escapeHtml(holding.note) + '</div>' : '';
        const valueClass = change.gain > 0 ? 'positive' : (change.gain < 0 ? 'negative' : '');
        return `<div class="holding-row">
          <div class="holding-main">
            <div class="holding-title"><strong>${escapeHtml(holding.name)}</strong><span class="holding-badge${badge}">${escapeHtml(meta.label)}</span></div>
            ${note}
            <div class="holding-sub">Invested ${escapeHtml(money(holding.invested))}</div>
          </div>
          <div class="holding-value">
            <strong>${escapeHtml(money(holding.currentValue))}</strong>
            <small class="${valueClass}">${escapeHtml(signedMoney(change.gain))}${change.pct === null ? '' : ' (' + (change.pct > 0 ? '+' : '') + change.pct + '%)'}</small>
          </div>
          <div class="row-actions">
            <button class="row-action sm" type="button" data-edit-holding="${escapeHtml(holding.id)}" aria-label="Edit holding: ${escapeHtml(holding.name)}">Edit</button>
            <button class="danger sm" type="button" data-del-holding="${escapeHtml(holding.id)}" aria-label="Delete holding: ${escapeHtml(holding.name)}">×</button>
          </div>
        </div>`;
      }).join('');
    }

    function showForm(holding) {
      editingId = holding ? holding.id : null;
      $('holdingFormTitle').textContent = holding ? 'Edit holding' : 'New holding';
      $('saveHoldingBtn').textContent = holding ? 'Save changes' : 'Save';
      $('deleteHoldingBtn').style.display = holding ? '' : 'none';
      $('holdingName').value = holding ? holding.name || '' : '';
      $('holdingType').value = holding && META[holding.type] ? holding.type : 'equity';
      $('holdingInvestedInput').value = holding && number(holding.invested) ? number(holding.invested) : '';
      $('holdingCurrent').value = holding && number(holding.currentValue) ? number(holding.currentValue) : '';
      $('holdingNote').value = holding ? holding.note || '' : '';
      $('holdingError').textContent = '';
      setFormVisible(true);
    }

    function hideForm() {
      editingId = null;
      $('holdingForm').reset();
      $('holdingFormTitle').textContent = 'New holding';
      $('saveHoldingBtn').textContent = 'Save';
      $('deleteHoldingBtn').style.display = 'none';
      $('holdingError').textContent = '';
      setFormVisible(false);
    }

    listActions();

    function listActions() {
      $('holdingList').addEventListener('click', async (event) => {
        const edit = event.target.closest('[data-edit-holding]');
        if (edit) {
          showForm(holdings.find((h) => h.id === edit.dataset.editHolding));
          return;
        }
        const del = event.target.closest('[data-del-holding]');
        if (!del) return;
        const holding = holdings.find((h) => h.id === del.dataset.delHolding);
        if (!holding || !confirm('Delete ' + holding.name + '?')) return;
        await DataProvider.deleteHolding(holding.id);
        if (editingId === holding.id) hideForm();
        await load();
        document.dispatchEvent(new Event('vm:holdings-changed'));
      });
    }

    $('addHoldingBtn').addEventListener('click', () => showForm(null));
    $('addHoldingPencil').addEventListener('click', () => showForm(null));
    $('cancelHoldingBtn').addEventListener('click', hideForm);

    $('holdingForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = $('holdingName').value.trim();
      const invested = Number($('holdingInvestedInput').value || 0);
      const currentValue = Number($('holdingCurrent').value || 0);
      const err = $('holdingError');
      if (!name) { err.textContent = 'Give this holding a name.'; $('holdingName').focus(); return; }
      if (!Number.isFinite(invested) || invested < 0 || !Number.isFinite(currentValue) || currentValue < 0) {
        err.textContent = 'Amounts must be zero or greater.';
        return;
      }
      const existing = editingId ? holdings.find((h) => h.id === editingId) : null;
      const record = Object.assign({}, existing || {}, {
        name,
        type: $('holdingType').value,
        invested,
        currentValue,
        note: $('holdingNote').value.trim()
      });
      const wasEditing = !!editingId;
      const button = $('saveHoldingBtn');
      button.disabled = true;
      button.textContent = 'Saving...';
      try {
        await DataProvider.saveHolding(record);
        hideForm();
        await load();
        document.dispatchEvent(new Event('vm:holdings-changed'));
      } catch (e) {
        err.textContent = e.message || 'Could not save holding.';
        button.textContent = wasEditing ? 'Save changes' : 'Save';
      } finally {
        button.disabled = false;
      }
    });

    $('deleteHoldingBtn').addEventListener('click', async () => {
      const holding = editingId ? holdings.find((h) => h.id === editingId) : null;
      if (!holding || !confirm('Delete ' + holding.name + '?')) return;
      await DataProvider.deleteHolding(holding.id);
      hideForm();
      await load();
      document.dispatchEvent(new Event('vm:holdings-changed'));
    });

    if (window.VittiCurrency) window.VittiCurrency.onChange(render);

    document.addEventListener('vm:external-change', () => { load().catch(() => {}); });

    await load();
  })();
})();
