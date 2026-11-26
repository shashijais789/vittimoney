// dashboard-overview.js — live snapshot hero + KPI strip for the dashboard.
// All figures are derived locally from encrypted DataProvider records. The pure
// helpers are exposed on window.VMOverviewMath for tests.

(function () {
  'use strict';

  const LIABILITY_TYPES = new Set(['credit', 'loan']);
  const MONTHS = 6;
  // Period toggles reuse the records from the last refresh: they never trigger
  // a new DataProvider read or a new monthly snapshot write.
  let trajectoryHorizon = 6;
  let trajectoryCache = null;

  function monthKey(date) {
    const d = date instanceof Date ? date : new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function shiftMonth(month, delta) {
    const parts = String(month || '').split('-');
    const year = Number(parts[0]);
    const number = Number(parts[1]);
    if (!Number.isFinite(year) || !Number.isFinite(number)) return monthKey();
    return monthKey(new Date(year, number - 1 + delta, 1));
  }

  function lastMonths(count, fromMonth) {
    const out = [];
    let current = fromMonth || monthKey();
    for (let i = 0; i < Math.max(0, count); i += 1) {
      out.unshift(current);
      current = shiftMonth(current, -1);
    }
    return out;
  }

  function netWorth(accounts) {
    let assets = 0;
    let liabilities = 0;
    for (const account of Array.isArray(accounts) ? accounts : []) {
      const balance = Number(account && account.balance) || 0;
      if (LIABILITY_TYPES.has(String(account && account.type).toLowerCase())) {
        liabilities += Math.abs(balance);
      } else {
        assets += balance;
      }
    }
    return { assets, liabilities, value: assets - liabilities };
  }

  function flowByMonth(transactions, count, now) {
    const months = lastMonths(count || MONTHS, monthKey(now));
    const totals = Object.fromEntries(months.map((m) => [m, { income: 0, expense: 0 }]));
    for (const txn of Array.isArray(transactions) ? transactions : []) {
      if (!txn || !txn.date || typeof txn.date !== 'string') continue;
      const month = txn.date.slice(0, 7);
      if (!Object.prototype.hasOwnProperty.call(totals, month)) continue;
      const amount = Number(txn.amount) || 0;
      if (txn.type === 'income') totals[month].income += amount;
      else if (txn.type === 'expense') totals[month].expense += amount;
    }
    return months.map((month) => ({
      month,
      income: totals[month].income,
      expense: totals[month].expense,
      net: totals[month].income - totals[month].expense
    }));
  }

  // Distinct, valid saved months. Duplicate writes for a month are one point.
  function netWorthHistoryMap(history) {
    const values = new Map();
    for (const record of Array.isArray(history) ? history : []) {
      if (record && record.month && Number.isFinite(Number(record.value)) && !values.has(record.month)) {
        values.set(record.month, Number(record.value));
      }
    }
    return values;
  }

  // Monthly figures from the onboarding money snapshot. saveBaseline() and
  // saved calculator runs already normalise annual income to a monthly amount;
  // `incomePeriod` is edit-form metadata and must not trigger a second divide.
  function monthlyBaseline(baseline) {
    const inputs = (baseline && baseline.inputs) || {};
    const income = Number(inputs.income) || 0;
    const expenses = Number(inputs.expenses) || 0;
    return { income, expenses, saved: income - expenses };
  }

  // Encrypted month-end net-worth records plus the live current value. With
  // fewer than two saved months there is no history to draw: carrying today's
  // value backwards would fabricate a flat six-month line. In that case only
  // the live point is returned and the series is flagged as partial.
  function netWorthSeries(history, accounts, count, now) {
    const months = lastMonths(count || MONTHS, monthKey(now));
    const values = netWorthHistoryMap(history);
    const live = {
      month: months[months.length - 1] || monthKey(now),
      value: netWorth(accounts).value,
      estimated: false,
      live: true
    };

    if (values.size < 2) {
      const partial = [live];
      partial.partial = true;
      partial.estimated = true;
      return partial;
    }

    // Carry the most recent known value into months between real snapshots,
    // including the start of the window when the first known month is earlier.
    const first = months[0];
    const before = Array.from(values.keys()).filter((month) => month < first).sort().pop();
    let carry = before ? values.get(before) : undefined;
    const series = months.map((month) => {
      if (values.has(month)) carry = values.get(month);
      return {
        month,
        value: carry === undefined ? null : carry,
        estimated: carry !== undefined && !values.has(month)
      };
    }).filter((point) => point.value !== null);

    const currentIndex = series.findIndex((point) => point.month === live.month);
    if (currentIndex >= 0) series[currentIndex] = live;
    else series.push(live);
    series.partial = false;
    series.estimated = false;
    return series;
  }

  // Returns a record when the current month is new or changed; null means the
  // stored value already matches and no write is needed.
  function netWorthRecord(history, worth, now) {
    const month = monthKey(now);
    const existing = (Array.isArray(history) ? history : []).find((r) => r && r.month === month);
    const same = existing
      && Number(existing.assets) === worth.assets
      && Number(existing.liabilities) === worth.liabilities
      && Number(existing.value) === worth.value;
    if (same) return null;
    const record = {
      month,
      assets: worth.assets,
      liabilities: worth.liabilities,
      value: worth.value,
      recordedAt: new Date(now).toISOString()
    };
    if (existing && existing.id) record.id = existing.id;
    return record;
  }

  function pctChange(current, previous) {
    if (!Number.isFinite(previous) || previous <= 0) return null;
    return Math.round(((current - previous) / previous) * 100);
  }

  function loanEmi(loan) {
    if (loan.monthlyEmi != null) return Number(loan.monthlyEmi) || 0;
    if (loan.emi != null) return Number(loan.emi) || 0;
    const principal = Number(loan.principal || loan.amount || 0) || 0;
    const rate = (Number(loan.annualRate || loan.rate || 0) || 0) / 1200;
    const months = Number(loan.monthsRemaining || loan.months || 0) || 0;
    if (!principal || !months) return 0;
    if (!rate) return principal / months;
    return principal * rate / (1 - Math.pow(1 + rate, -months));
  }

  function summarize(data, now) {
    const input = data || {};
    const worth = netWorth(input.accounts);
    const month = monthKey(now);
    const flows = flowByMonth(input.transactions, MONTHS, now);
    const thisFlow = flows.length ? flows[flows.length - 1] : { income: 0, expense: 0, net: 0 };
    const prevFlow = flows.length > 1 ? flows[flows.length - 2] : { net: 0 };

    // The baseline is a fallback for a month with no recorded activity, never
    // a top-up on top of real transactions. A single income or expense entry
    // means the user has started tracking and the baseline must step aside.
    const baselineInput = input.baseline;
    const baselineInputs = baselineInput && baselineInput.inputs;
    const hasBaseline = Boolean(baselineInputs && (
      baselineInputs.income != null || baselineInputs.expenses != null
    ));
    const hasRealFlow = (Array.isArray(input.transactions) ? input.transactions : []).some((txn) => (
      txn && typeof txn.date === 'string' && txn.date.slice(0, 7) === month
      && (txn.type === 'income' || txn.type === 'expense')
    ));
    const usedBaseline = hasBaseline && !hasRealFlow;
    if (usedBaseline && flows.length) {
      const base = monthlyBaseline(baselineInput);
      thisFlow.income = base.income;
      thisFlow.expense = base.expenses;
      thisFlow.net = base.saved;
    }

    const holdings = Array.isArray(input.holdings) ? input.holdings : [];
    const invested = holdings.reduce((sum, h) => sum + (Number(h && h.invested) || 0), 0);
    const currentValue = holdings.reduce((sum, h) => sum + (Number(h && h.currentValue) || 0), 0);

    const loans = (Array.isArray(input.loans) ? input.loans : [])
      .filter((loan) => (Number(loan && loan.principal) || 0) > 0);
    const emi = loans.reduce((sum, loan) => sum + loanEmi(loan), 0);

    const trend = netWorthSeries(input.netWorthHistory, input.accounts, MONTHS, now);
    const savedHistory = netWorthHistoryMap(input.netWorthHistory);
    const priorMonth = Array.from(savedHistory.keys()).filter((key) => key < month).sort().pop();
    const hasHistoryBaseline = savedHistory.size >= 2 && Boolean(priorMonth);
    const netWorthDelta = hasHistoryBaseline ? pctChange(worth.value, savedHistory.get(priorMonth)) : null;

    return {
      netWorth: worth,
      flows,
      trend,
      saved: thisFlow.net,
      income: thisFlow.income,
      expense: thisFlow.expense,
      savingsDelta: pctChange(thisFlow.net, prevFlow.net),
      netWorthDelta,
      hasHistoryBaseline,
      usedBaseline,
      invested: currentValue,
      cost: invested,
      portfolioReturn: pctChange(currentValue, invested),
      emi,
      emiCount: loans.length
    };
  }

  function sparkPath(series) {
    const values = (Array.isArray(series) ? series : []).map((point) => (
      Number(point && (point.value != null ? point.value : point.net)) || 0
    ));
    if (!values.length) return { line: '', area: '' };
    const min = Math.min(0, ...values);
    const max = Math.max(1, ...values);
    const span = max - min || 1;
    if (values.length === 1) {
      // A single known point is a dot, not a trend or a filled area.
      const y = 88 - ((values[0] - min) / span) * 76;
      return { line: 'M160.0,' + y.toFixed(1) + ' L160.0,' + y.toFixed(1), area: '' };
    }
    const points = values.map((value, i) => {
      const x = values.length === 1 ? 0 : (i / (values.length - 1)) * 320;
      const y = 88 - ((value - min) / span) * 76;
      return [x, y];
    });
    const line = points.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1)).join(' ');
    return { line, area: line + ' L320,96 L0,96 Z' };
  }

  window.VMOverviewMath = {
    LIABILITY_TYPES, MONTHS, monthKey, shiftMonth, lastMonths,
    netWorth, flowByMonth, netWorthHistoryMap, monthlyBaseline,
    netWorthSeries, netWorthRecord, pctChange, loanEmi, summarize, sparkPath
  };

  (async function init() {
    const ready = window.AppReady ? await window.AppReady : false;
    if (ready !== true || !document.getElementById('overviewNetWorth')) return;

    function $(id) { return document.getElementById(id); }
    function symbol() { return window.VittiCurrency ? window.VittiCurrency.symbol : '₹'; }
    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
      ));
    }
    // Local calendar day: toISOString() would shift the day west of UTC.
    function isoDay(date) {
      if (!(date instanceof Date)) return '';
      return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
        '-' + String(date.getDate()).padStart(2, '0');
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
    function setDelta(el, value, fallback) {
      if (value === null || !Number.isFinite(value)) {
        el.textContent = fallback;
        el.className = 'kpi-delta';
        return;
      }
      el.textContent = (value > 0 ? '+' : '') + value + '% vs last month';
      el.className = 'kpi-delta ' + (value > 0 ? 'up' : (value < 0 ? 'down' : ''));
    }

    const rangeButtons = [$('overviewRange6M'), $('overviewRange24M')].filter(Boolean);
    const changeIds = ['overviewChangeNetWorth', 'overviewChangeCashFlow', 'overviewChangeOther'];
    const otherDisclosure = 'Other is not an investment return; it is a residual.';

    function syncRangeControls(enabled) {
      for (const button of rangeButtons) {
        button.disabled = !enabled;
        const months = Number(button.dataset.months) === 24 ? 24 : 6;
        button.setAttribute('aria-pressed', String(trajectoryHorizon === months));
      }
    }

    function setTrajectoryFallback() {
      syncRangeControls(false);
      const note = $('overviewTrajectoryNote');
      if (note) note.textContent = 'Showing the six-month trend. ' + otherDisclosure;
      for (const id of changeIds) {
        const el = $(id);
        if (el) el.textContent = '—';
      }
    }

    function trajectoryAriaLabel(result) {
      const points = Array.isArray(result.points) ? result.points : [];
      const estimated = points.filter((point) => point && point.estimated).length;
      const live = points.filter((point) => point && point.live).length;
      const recorded = points.filter((point) => point && point.recorded).length;
      const period = trajectoryHorizon === 24 ? '24M (last 24 months)' : '6M (last 6 months)';
      const detail = points.map((point) => (
        point.month + ' ' + money(point.value) +
        (point.estimated ? ' estimated' : point.live ? ' live' : '')
      )).join(', ');
      return 'Net worth over ' + period + ': ' + recorded + ' recorded, ' +
        estimated + ' estimated, ' + live + ' live.' + (detail ? ' ' + detail : '');
    }

    function renderTrajectory() {
      const builder = window.VMNetWorthTrajectory && window.VMNetWorthTrajectory.build;
      if (typeof builder !== 'function' || !trajectoryCache) {
        setTrajectoryFallback();
        return;
      }
      const now = trajectoryCache.now;
      let result;
      try {
        result = builder({
          history: trajectoryCache.history,
          accounts: trajectoryCache.accounts,
          transactions: trajectoryCache.transactions,
          horizon: trajectoryHorizon
        }, window.VMOverviewMath.monthKey(now));
      } catch (e) {
        setTrajectoryFallback();
        return;
      }
      if (!result || !Array.isArray(result.points) || !result.change) {
        setTrajectoryFallback();
        return;
      }
      const paths = sparkPath(result.points);
      $('overviewSparkLine').setAttribute('d', paths.line);
      $('overviewSparkArea').setAttribute('d', paths.area);
      $('overviewSpark').setAttribute('aria-label', trajectoryAriaLabel(result));
      const change = result.change;
      const values = {
        overviewChangeNetWorth: change.netWorth,
        overviewChangeCashFlow: change.recordedCashFlow,
        overviewChangeOther: change.other
      };
      for (const id of changeIds) {
        const el = $(id);
        if (el) el.textContent = money(values[id]);
      }
      const note = $('overviewTrajectoryNote');
      if (note) {
        const message = typeof result.message === 'string' ? result.message.trim() : '';
        const partialNote = !message && result.partial
          ? 'Only one saved snapshot is available; no other months are drawn.'
          : '';
        const prefix = message || partialNote;
        note.textContent = (prefix ? prefix + ' ' : '') + otherDisclosure;
      }
      syncRangeControls(true);
    }

    for (const button of rangeButtons) {
      button.addEventListener('click', () => {
        if (!trajectoryCache || !(window.VMNetWorthTrajectory && window.VMNetWorthTrajectory.build)) return;
        trajectoryHorizon = Number(button.dataset.months) === 24 ? 24 : 6;
        syncRangeControls(true);
        renderTrajectory();
      });
    }

    // Deterministic, read-only cards. Uses only the arrays already fetched by
    // refresh(): no DataProvider call, no write, no clock read beyond `now`.
    function renderNext(accounts, transactions, now) {
      const host = $('overviewNextCards');
      const api = window.VMOverviewNext;
      if (!host || !api || typeof api.select !== 'function' || !api.SAFE_HREFS) return;
      const today = isoDay(now);
      let cashflow;
      if (typeof api.cashflowCoverage === 'function') {
        try {
          cashflow = api.cashflowCoverage(transactions, { today });
        } catch (error) {
          cashflow = undefined;
        }
      }
      try {
        const cards = api.select({ accounts, transactions, cashflow }, { today });
        if (!Array.isArray(cards)) return;
        const html = [];
        let kept = 0;
        for (const item of cards) {
          if (kept >= 2) break;
          if (!item || !api.SAFE_HREFS.has(item.href)) continue;
          html.push(
            '<article class="overview-next-card">' +
              '<h3>' + escapeHtml(item.title) + '</h3>' +
              '<p class="dash-card-sub">' + escapeHtml(item.detail) + '</p>' +
              '<a class="card-link" href="' + escapeHtml(item.href) + '">' + escapeHtml(item.cta) + '</a>' +
              '<details class="overview-next-why"><summary>Why am I seeing this?</summary>' +
              '<p class="dash-card-sub">' + escapeHtml(item.why) + '</p></details>' +
            '</article>'
          );
          kept += 1;
        }
        host.innerHTML = html.join('');
      } catch (error) {
        host.innerHTML = '';
      }
    }

    async function refresh() {
      const now = new Date();
      const [accounts, transactions, holdings, loans, history, baseline] = await Promise.all([
        DataProvider.listAccounts(),
        DataProvider.listTransactions(),
        DataProvider.listHoldings(),
        DataProvider.listLoans(),
        DataProvider.listNetWorthHistory(),
        DataProvider.getLatestSnapshot()
      ]);
      trajectoryCache = { accounts, transactions, history, now };
      const info = summarize({
        accounts, transactions, holdings, loans, netWorthHistory: history, baseline
      }, now);

      // Store one encrypted value per month; the live figure overwrites the
      // current month until the next month begins.
      const record = netWorthRecord(history, info.netWorth, now);
      if (record) {
        try {
          await DataProvider.saveNetWorthSnapshot(record);
        } catch (e) {
          console.warn('Could not save net-worth history:', e);
        }
      }

      $('overviewNetWorth').textContent = money(info.netWorth.value);
      $('overviewSaved').textContent = money(info.saved);
      const savedNote = $('overviewSavedNote');
      if (savedNote) {
        savedNote.hidden = !info.usedBaseline;
        savedNote.textContent = 'From your profile baseline until you add transactions';
      }
      $('overviewInvested').textContent = money(info.invested);
      $('overviewEmi').textContent = money(info.emi);

      const badge = $('overviewDelta');
      if (info.netWorthDelta === null) {
        badge.textContent = 'No baseline';
        badge.className = 'delta';
        badge.title = 'Net-worth history is saved each month; two months are needed for a change.';
      } else {
        badge.textContent = (info.netWorthDelta > 0 ? '+' : '') + info.netWorthDelta + '%';
        badge.className = 'delta ' + (info.netWorthDelta > 0 ? 'up' : (info.netWorthDelta < 0 ? 'down' : ''));
        badge.title = 'Change from the previous recorded month';
      }

      $('kpiNetWorth').textContent = money(info.netWorth.value);
      $('kpiNetWorthDelta').textContent = escapeHtml(
        'Assets ' + money(info.netWorth.assets) + ' − liabilities ' + money(info.netWorth.liabilities)
      );
      $('kpiSavings').textContent = money(info.saved);
      setDelta(
        $('kpiSavingsDelta'),
        info.usedBaseline ? null : info.savingsDelta,
        info.usedBaseline ? 'From your profile baseline' : 'Income − expenses'
      );
      $('kpiEmiCount').textContent = String(info.emiCount);
      $('kpiEmiDelta').textContent = info.emiCount
        ? money(info.emi) + ' per month'
        : 'No active loans';
      $('kpiReturn').textContent = info.portfolioReturn === null
        ? '—'
        : (info.portfolioReturn > 0 ? '+' : '') + info.portfolioReturn + '%';
      $('kpiReturnDelta').textContent = info.invested
        ? money(info.invested) + ' invested'
        : 'No holdings yet';

      const paths = sparkPath(info.trend);
      $('overviewSparkLine').setAttribute('d', paths.line);
      $('overviewSparkArea').setAttribute('d', paths.area);
      $('overviewSpark').setAttribute('aria-label', info.hasHistoryBaseline
        ? 'Net worth across recorded months and the current live value: ' + info.trend
          .map((point) => point.month + ' ' + money(point.value)).join(', ')
        : 'Net worth tracking starts this month; monthly history is saved going forward.');
      renderTrajectory();
      renderNext(accounts, transactions, now);
    }

    document.addEventListener('vm:transactions-changed', refresh);
    document.addEventListener('vm:holdings-changed', refresh);
    document.addEventListener('vm:records-changed', refresh);
    if (window.VittiCurrency) window.VittiCurrency.onChange(refresh);
    await refresh();
  })();
})();
