// dashboard-budget.js — monthly budget vs actual for the encrypted dashboard.
// Budget records live in the existing DataProvider `budgets` store; spending is
// derived from transactions for the selected month. The pure helpers are
// exposed on window.VMBudgetMath for tests.

(function () {
  'use strict';

  const CATEGORIES = [
    { key: 'food', label: 'Food & dining' },
    { key: 'transport', label: 'Transport' },
    { key: 'shopping', label: 'Shopping' },
    { key: 'bills', label: 'Bills & utilities' },
    { key: 'health', label: 'Health' },
    { key: 'entertainment', label: 'Entertainment' },
    { key: 'other', label: 'Other' }
  ];
  const LABELS = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));

  // One shared date boundary: a missing helper fails closed, never throws.
  function calendarDay(value) {
    const helper = typeof window !== 'undefined' && window.VMCalendarDay && window.VMCalendarDay.day;
    return typeof helper === 'function' ? helper(value) : '';
  }

  function monthKey(date) {
    const d = date || new Date();
    if (typeof d === 'string') return d.slice(0, 7);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function shiftMonth(month, delta) {
    const parts = String(month || '').split('-');
    const year = Number(parts[0]);
    const monthNumber = Number(parts[1]);
    if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return monthKey();
    const d = new Date(year, monthNumber - 1 + delta, 1);
    return monthKey(d);
  }

  function monthBounds(month) {
    const parts = String(month || '').split('-');
    const year = Number(parts[0]);
    const monthNumber = Number(parts[1]);
    if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return null;
    return {
      from: month + '-01',
      to: month + '-' + String(new Date(year, monthNumber, 0).getDate()).padStart(2, '0')
    };
  }

  function formatMonth(month) {
    const parts = String(month || '').split('-');
    const year = Number(parts[0]);
    const monthNumber = Number(parts[1]);
    if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return String(month || '');
    return new Date(year, monthNumber - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }

  function categorySpend(transactions, month) {
    const spend = {};
    const bounds = monthBounds(month);
    if (!bounds) return spend;
    for (const txn of transactions || []) {
      if (!txn || txn.type !== 'expense' || !txn.date) continue;
      const date = calendarDay(txn.date);
      if (!date || date < bounds.from || date > bounds.to) continue;
      const category = String(txn.category || 'other');
      const amount = Number(txn.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      spend[category] = (spend[category] || 0) + amount;
    }
    return spend;
  }

  function budgetSummary(budget, spend) {
    const limits = (budget && budget.limits) || {};
    const actuals = spend || {};
    const keys = new Set([
      ...CATEGORIES.map((c) => c.key).filter((k) => Number(limits[k]) > 0),
      ...Object.keys(actuals).filter((k) => Number(actuals[k]) > 0)
    ]);
    const rows = Array.from(keys).map((key) => {
      const limit = Math.max(0, Number(limits[key]) || 0);
      const actual = Math.max(0, Number(actuals[key]) || 0);
      const remaining = limit - actual;
      const pct = limit > 0 ? Math.round((actual / limit) * 100) : 0;
      return {
        key,
        label: LABELS[key] || key.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        limit, actual, remaining, pct,
        state: limit === 0 ? 'none' : (pct > 100 ? 'over' : (pct >= 80 ? 'warn' : 'ok'))
      };
    });
    rows.sort((a, b) => {
      if (a.state === 'over' && b.state !== 'over') return -1;
      if (b.state === 'over' && a.state !== 'over') return 1;
      return b.actual - a.actual;
    });
    const totalLimit = rows.reduce((sum, r) => sum + r.limit, 0);
    const totalActual = rows.reduce((sum, r) => sum + r.actual, 0);
    return {
      rows,
      totalLimit,
      totalActual,
      totalRemaining: totalLimit - totalActual,
      overCount: rows.filter((r) => r.state === 'over').length
    };
  }

  window.VMBudgetMath = {
    CATEGORIES, monthKey, shiftMonth, monthBounds, formatMonth, categorySpend, budgetSummary
  };

  (async function init() {
    const ready = window.AppReady ? await window.AppReady : false;
    if (ready !== true || !$('budgetList')) return;

    let month = monthKey();
    let budget = null;
    let currencySymbol = '₹';

    function $(id) { return document.getElementById(id); }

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

    function symbol() {
      // Stored money stays INR; never label an unconverted value with a
      // foreign symbol when the display currency changes.
      return '₹';
    }

    function setFormVisible(show) {
      $('editBudgetBtn').setAttribute('aria-expanded', String(show));
      if (show) {
        window.VMModal.open({
          title: $('budgetFormTitle').textContent,
          element: $('budgetForm'),
          focus: '#budget_food',
          onClose: hideForm
        });
      } else if (window.VMModal.isOpen()) {
        window.VMModal.close(true);
      }
    }

    async function refresh() {
      budget = await DataProvider.getBudget(month);
      const transactions = await DataProvider.listTransactions();
      const summary = budgetSummary(budget, categorySpend(transactions, month));

      $('budgetMonthLabel').textContent = formatMonth(month);
      $('budgetTotalLimit').textContent = money(summary.totalLimit);
      $('budgetTotalActual').textContent = money(summary.totalActual);
      const remaining = $('budgetTotalRemaining');
      // Without any limit there is nothing to be "remaining" from; a red
      // negative figure would read as an overspend that never happened.
      if (!(summary.totalLimit > 0)) {
        remaining.textContent = '—';
        remaining.className = 'dash-mini-val';
      } else {
        remaining.textContent = money(summary.totalRemaining);
        remaining.className = 'dash-mini-val ' + (summary.totalRemaining < 0 ? 'negative' : 'positive');
      }
      $('budgetStatus').textContent = summary.overCount > 0
        ? summary.overCount + (summary.overCount === 1 ? ' category over budget' : ' categories over budget')
        : (budget ? 'On track' : 'No budget set for this month');

      // W8: over-budget categories echo into the Monthly review so the two
      // cards are not separate, unrelated numbers.
      const echo = document.getElementById('reviewBudgetEcho');
      if (echo) {
        const over = summary.rows.filter((row) => row.state === 'over');
        if (over.length) {
          echo.hidden = false;
          echo.textContent = 'Over budget in ' + over.map((row) => (
            row.label + ' (' + money(row.actual) + ' of ' + money(row.limit) + ')'
          )).join(', ') + '. The spend breakdown is in this review.';
        } else {
          echo.hidden = true;
          echo.textContent = '';
        }
      }

      document.querySelectorAll('#budgetForm [data-suffix]').forEach((el) => { el.dataset.suffix = symbol(); });
      const list = $('budgetList');
      if (summary.rows.length === 0) {
        list.innerHTML = '<p class="empty-state">No spending or limits yet for this month. Set a budget to get started.</p>';
        return;
      }
      list.innerHTML = summary.rows.map((row) => {
        const width = Math.min(100, Math.max(0, row.pct));
        const detail = row.limit > 0
          ? money(row.actual) + ' of ' + money(row.limit) + ' · ' + (row.remaining >= 0 ? money(row.remaining) + ' left' : money(-row.remaining) + ' over')
          : money(row.actual) + ' · no limit set';
        return `<div class="budget-row" data-state="${row.state}">
          <div class="budget-main">
            <div class="budget-title"><strong>${escapeHtml(row.label)}</strong><span class="budget-pct ${row.state}">${row.limit > 0 ? row.pct + '%' : 'No limit'}</span></div>
            <div class="budget-sub">${escapeHtml(detail)}</div>
            <div class="budget-bar" role="progressbar" aria-label="Budget used for ${escapeHtml(row.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.max(0, row.pct))}">
              <i style="width:${width}%"></i>
            </div>
          </div>
        </div>`;
      }).join('');
    }

    // Prefills are advisory only: accept the seven known keys and values that
    // are already finite, non-negative and rounded to two decimals. Nothing
    // here writes to DataProvider; only the form's submit handler can save.
    function validatedLimits(value) {
      try {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const validated = {};
        CATEGORIES.forEach((category) => {
          const raw = value[category.key];
          if (typeof raw !== 'number' && typeof raw !== 'string') return;
          if (typeof raw === 'string' && raw.trim() === '') return;
          const parsed = Number(raw);
          if (!Number.isFinite(parsed) || parsed < 0) return;
          const rounded = Math.round((parsed + Number.EPSILON) * 100) / 100;
          if (rounded !== parsed) return;
          validated[category.key] = parsed;
        });
        return validated;
      } catch (error) {
        return null;
      }
    }

    function showForm(prefill) {
      const values = validatedLimits(prefill);
      $('budgetFormTitle').textContent = budget ? 'Edit monthly budget' : 'Set monthly budget';
      $('saveBudgetBtn').textContent = budget ? 'Save changes' : 'Save';
      $('deleteBudgetBtn').style.display = budget ? '' : 'none';
      const limits = values || ((budget && budget.limits) || {});
      CATEGORIES.forEach((category) => {
        const input = $('budget_' + category.key);
        if (input) input.value = Number(limits[category.key]) > 0 ? Number(limits[category.key]) : '';
      });
      $('budgetError').textContent = '';
      setFormVisible(true);
    }

    function hideForm() {
      $('budgetError').textContent = '';
      CATEGORIES.forEach((category) => {
        const input = $('budget_' + category.key);
        if (input) input.value = '';
      });
      setFormVisible(false);
    }

    $('budgetPrev').addEventListener('click', () => { month = shiftMonth(month, -1); hideForm(); refresh(); });
    $('budgetNext').addEventListener('click', () => { month = shiftMonth(month, 1); hideForm(); refresh(); });
    $('budgetToday').addEventListener('click', () => { month = monthKey(); hideForm(); refresh(); });
    $('editBudgetBtn').addEventListener('click', () => showForm());
    $('editBudgetPencil').addEventListener('click', () => showForm());
    document.addEventListener('vm:budget-prefill', (event) => {
      const detail = event && event.detail;
      const validated = validatedLimits(detail && detail.limits);
      if (validated === null) return;
      showForm(validated);
    });
    $('cancelBudgetBtn').addEventListener('click', hideForm);

    $('budgetForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const limits = {};
      let hasLimit = false;
      for (const category of CATEGORIES) {
        const raw = $('budget_' + category.key).value;
        if (raw === '') continue;
        const value = Number(raw);
        if (!Number.isFinite(value) || value < 0) {
          $('budgetError').textContent = 'Limits must be zero or greater.';
          $('budget_' + category.key).focus();
          return;
        }
        if (value > 0) { limits[category.key] = value; hasLimit = true; }
      }
      if (!hasLimit) {
        $('budgetError').textContent = 'Enter at least one category limit.';
        return;
      }
      const btn = $('saveBudgetBtn');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        const record = Object.assign({}, budget || {}, { month, limits });
        await DataProvider.saveBudget(record);
        hideForm();
        await refresh();
        // Alerts depend on the current limits; keep them in sync without
        // coupling this module to the alerts renderer.
        document.dispatchEvent(new Event('vm:budget-changed'));
      } catch (e) {
        $('budgetError').textContent = e.message || 'Could not save budget.';
      } finally {
        btn.disabled = false;
        btn.textContent = budget ? 'Save changes' : 'Save';
      }
    });

    $('deleteBudgetBtn').addEventListener('click', async () => {
      if (!budget) return;
      const ok = window.VMModal
        ? await window.VMModal.confirm({ title: 'Delete budget', message: 'Delete the budget for ' + formatMonth(month) + '?', confirmLabel: 'Delete', danger: true })
        : window.confirm('Delete the budget for ' + formatMonth(month) + '?');
      if (!ok) return;
      await DataProvider.deleteBudget(budget.id);
      hideForm();
      await refresh();
      document.dispatchEvent(new Event('vm:budget-changed'));
    });

    document.addEventListener('vm:transactions-changed', refresh);
    if (window.VittiCurrency) {
      window.VittiCurrency.onChange(() => {
        currencySymbol = window.VittiCurrency.symbol;
        refresh();
      });
    }

    await refresh();
  })();
})();
