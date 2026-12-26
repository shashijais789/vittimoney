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

  // Holding value used in net worth: the current value, or the amount invested
  // while the current value has not been filled in yet (the add form allows ₹0).
  function holdingValue(holding) {
    const current = Number(holding && holding.currentValue) || 0;
    if (current > 0) return current;
    return Math.max(0, Number(holding && holding.invested) || 0);
  }

  // Net worth as the headline promises: every asset recorded (accounts and
  // investments) minus every liability recorded (credit cards and loans).
  // `netWorth(accounts)` stays accounts-only for liquid-cash consumers.
  function fullNetWorth(accounts, holdings, loans) {
    const base = netWorth(accounts);
    const investments = (Array.isArray(holdings) ? holdings : [])
      .reduce((sum, h) => sum + holdingValue(h), 0);
    const loanTotal = (Array.isArray(loans) ? loans : [])
      .reduce((sum, loan) => sum + Math.max(0, Number(loan && loan.principal) || 0), 0);
    const assets = base.assets + investments;
    const liabilities = base.liabilities + loanTotal;
    return {
      assets,
      liabilities,
      value: assets - liabilities,
      cash: base.assets,
      investments,
      cards: base.liabilities,
      loans: loanTotal,
      basis: 'all'
    };
  }

  // Month records saved before net worth included investments and loans hold
  // an accounts-only value. When the person has neither, both definitions
  // agree and the old months stay usable; otherwise they would draw a false
  // jump, so only records saved on the full basis are kept.
  function comparableHistory(history, holdings, loans) {
    const rows = Array.isArray(history) ? history : [];
    const hasExtras = (Array.isArray(holdings) && holdings.some((h) => holdingValue(h) > 0))
      || (Array.isArray(loans) && loans.some((l) => (Number(l && l.principal) || 0) > 0));
    if (!hasExtras) return rows;
    return rows.filter((record) => record && record.basis === 'all');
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
  function netWorthSeries(history, accounts, count, now, liveWorth) {
    const months = lastMonths(count || MONTHS, monthKey(now));
    const values = netWorthHistoryMap(history);
    const live = {
      month: months[months.length - 1] || monthKey(now),
      value: liveWorth && Number.isFinite(liveWorth.value) ? liveWorth.value : netWorth(accounts).value,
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
      && Number(existing.value) === worth.value
      && (!worth.basis || existing.basis === worth.basis);
    if (same) return null;
    const record = {
      month,
      assets: worth.assets,
      liabilities: worth.liabilities,
      value: worth.value,
      recordedAt: new Date(now).toISOString()
    };
    if (worth.basis) record.basis = worth.basis;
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

  // Corpus counted toward FIRE: recorded investments when there are any,
  // otherwise the corpus typed into the money snapshot. The larger wins so an
  // older snapshot figure is not silently dropped while holdings are partial.
  function fireCorpus(snapshot, holdings) {
    const typed = Number(snapshot && snapshot.corpus) || 0;
    const recorded = (Array.isArray(holdings) ? holdings : []).reduce((sum, h) => sum + holdingValue(h), 0);
    return Math.max(typed, recorded);
  }

  function summarize(data, now) {
    const input = data || {};
    const worth = fullNetWorth(input.accounts, input.holdings, input.loans);
    const history = comparableHistory(input.netWorthHistory, input.holdings, input.loans);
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

    // The profile baseline holds gross income. Estimate what is actually left
    // (after estimated tax and saved EMIs) so this matches the Income & tax
    // card's savings capacity instead of overstating it.
    if (usedBaseline && flows.length && window.VMFinance && thisFlow.income > 0) {
      try {
        const planInputs = (input.planSnapshot && input.planSnapshot.inputs) || {};
        const tax = window.VMFinance.tax({
          annualIncome: thisFlow.income * 12,
          salaried: planInputs.salaried !== false,
          deductions: planInputs.deductions || {},
          regime: 'auto'
        });
        const netIncome = Number(tax && tax.netMonthly) > 0
          ? Number(tax.netMonthly)
          : thisFlow.income - (Number(tax && tax.tax) || 0) / 12;
        thisFlow.income = netIncome;
        thisFlow.net = netIncome - thisFlow.expense - emi;
      } catch (e) { /* keep the simple baseline */ }
    }

    const trend = netWorthSeries(history, input.accounts, MONTHS, now, worth);
    const savedHistory = netWorthHistoryMap(history);
    const priorMonth = Array.from(savedHistory.keys()).filter((key) => key < month).sort().pop();
    const hasHistoryBaseline = savedHistory.size >= 2 && Boolean(priorMonth);
    const netWorthDelta = hasHistoryBaseline ? pctChange(worth.value, savedHistory.get(priorMonth)) : null;

    // Savings rate from recorded 3-month cashflow health (preferred), else fall back to this month.
    let savingsRate = null;
    let savingsRateLabel = 'From recorded cash flow';
    if (window.VMCashflowHealth && Array.isArray(input.transactions)) {
      try {
        const health = window.VMCashflowHealth.build({ transactions: input.transactions, today: isoDay(now) });
        if (health && health.savingsRate !== null && health.savingsRate !== undefined) {
          savingsRate = health.savingsRate;
          savingsRateLabel = health.complete ? 'Recorded · 3 complete months' : 'Building history';
        }
      } catch (e) { /* ignore cashflow health */ }
    }
    if (savingsRate === null && thisFlow.income > 0) {
      savingsRate = Math.round((thisFlow.net / thisFlow.income) * 1000) / 10;
      savingsRateLabel = usedBaseline ? 'From your profile baseline' : 'This month';
    } else if (savingsRate === null && thisFlow.income <= 0) {
      savingsRateLabel = 'Add income to see your rate';
    }

    // FIRE progress from plan snapshot + goal.
    let fireProgress = null;
    let fireYears = null;
    const snapshot = input.planSnapshot && input.planSnapshot.inputs ? input.planSnapshot.inputs : null;
    const goal = input.planGoal || {};
    if (snapshot && window.VMFinance && window.VMPlan) {
      try {
        const monthlyIncome = window.VMPlan.savedMonthlyIncome(snapshot);
        const tax = window.VMFinance.tax({
          annualIncome: monthlyIncome * 12,
          salaried: snapshot.salaried !== false,
          deductions: snapshot.deductions || {},
          regime: 'auto'
        });
        const derivedAge = snapshot.dob ? window.VMPlan.ageFromDob(snapshot.dob) : NaN;
        const fire = window.VMFinance.fire({
          currentAge: Number.isFinite(derivedAge) ? derivedAge : (Number(snapshot.age) || 30),
          targetAge: Number(snapshot.targetAge || goal.targetAge) || 60,
          monthlyExpenses: Number(snapshot.expenses) || 0,
          currentCorpus: fireCorpus(snapshot, holdings),
          inflation: Number(goal.inflation != null ? goal.inflation : 6),
          expectedReturn: Number(goal.expectedReturn != null ? goal.expectedReturn : 8),
          swr: Number(goal.swr != null ? goal.swr : 4),
          lifestyle: goal.lifestyle || 'standard',
          partTimeIncome: Number(goal.partTimeIncome) || 0
        });
        if (fire && fire.targetAtRetirement > 0) {
          fireProgress = Math.min(999, Math.round((fire.currentCorpus / fire.targetAtRetirement) * 1000) / 10);
        }
        fireYears = fire && Number.isFinite(fire.years) ? fire.years : null;
      } catch (e) { /* ignore fire */ }
    }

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
      emiCount: loans.length,
      savingsRate,
      savingsRateLabel,
      fireProgress,
      fireYears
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
    netWorth, fullNetWorth, holdingValue, comparableHistory, fireCorpus, flowByMonth, netWorthHistoryMap, monthlyBaseline,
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

    // W4: no trend can be drawn from a single month. Say so plainly, hide the
    // chart and its period toggles, and do not show invented change figures.
    function showHistoryStart(message) {
      // One sentence, one place: the history-start paragraph carries the
      // message and the trajectory note stays empty so nothing repeats.
      const note = $('overviewTrajectoryNote');
      if (note) note.textContent = '';
      const spark = $('overviewSpark');
      if (spark) spark.setAttribute('hidden', '');
      const range = $('overviewTrajectoryRange');
      if (range) range.hidden = true;
      const historyStart = $('overviewHistoryStart');
      if (historyStart) {
        historyStart.textContent = (message || 'History starts this month.')
          + ' Net worth is saved once a month on this device; the chart appears once there are two months to compare.';
        historyStart.hidden = false;
      }
      const change = $('overviewChange');
      if (change) change.hidden = true;
    }

    function showTrend() {
      const spark = $('overviewSpark');
      if (spark) spark.removeAttribute('hidden');
      const range = $('overviewTrajectoryRange');
      if (range) range.hidden = false;
      const historyStart = $('overviewHistoryStart');
      if (historyStart) historyStart.hidden = true;
      const change = $('overviewChange');
      if (change) change.hidden = false;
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
          liveValue: trajectoryCache.liveValue,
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
      if (result.state === 'one-snapshot' || result.points.length < 2) {
        showHistoryStart(typeof result.message === 'string' ? result.message.trim() : '');
        return;
      }
      showTrend();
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
    function renderNext(accounts, transactions, now, lastBackup) {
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
        const cards = api.select({ accounts, transactions, cashflow, lastBackup }, { today });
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
      const [accounts, transactions, holdings, loans, history, baseline, snapshots, goals] = await Promise.all([
        DataProvider.listAccounts(),
        DataProvider.listTransactions(),
        DataProvider.listHoldings(),
        DataProvider.listLoans(),
        DataProvider.listNetWorthHistory(),
        DataProvider.getLatestSnapshot(),
        DataProvider.listBaselineSnapshots().catch(() => []),
        DataProvider.listGoals().catch(() => [])
      ]);
      const planSnapshot = (snapshots && snapshots[0]) || null;
      const planGoal = (goals || []).find((g) => g.kind === 'fire') || null;
      const info = summarize({
        accounts, transactions, holdings, loans, netWorthHistory: history, baseline, planSnapshot, planGoal
      }, now);
      trajectoryCache = {
        accounts,
        transactions,
        history: comparableHistory(history, holdings, loans),
        liveValue: info.netWorth.value,
        now
      };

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
      const breakdown = $('overviewNetWorthBreakdown');
      if (breakdown) {
        const w = info.netWorth;
        const hasAny = w.assets || w.liabilities;
        // Always one line (never toggled hidden) so adding a first record
        // does not shift everything below the hero.
        breakdown.hidden = false;
        breakdown.textContent = hasAny
          ? 'Assets ' + money(w.assets) + ' (accounts ' + money(w.cash) + ' · investments ' + money(w.investments) + ')'
            + ' − Liabilities ' + money(w.liabilities) + ' (loans ' + money(w.loans) + ' · cards ' + money(w.cards) + ')'
          : 'Add accounts, investments or loans to see what makes up your net worth.';
      }
      $('overviewSaved').textContent = money(info.saved);
      const savedLabel = $('overviewSavedLabel');
      if (savedLabel) {
        savedLabel.textContent = 'Saved this month · ' + (info.usedBaseline ? 'Estimated' : 'Recorded');
      }
      const savedNote = $('overviewSavedNote');
      if (savedNote) {
        savedNote.hidden = !info.usedBaseline;
        savedNote.textContent = 'From your profile baseline (after estimated tax and EMIs) until you add transactions';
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

      // New W2 KPI strip
      const kpiSavingsRateEl = $('kpiSavingsRate');
      const kpiSavingsRateDeltaEl = $('kpiSavingsRateDelta');
      if (kpiSavingsRateEl) {
        if (info.savingsRate === null) {
          kpiSavingsRateEl.textContent = '—';
          kpiSavingsRateDeltaEl.textContent = info.savingsRateLabel || 'Add income to see your rate';
        } else {
          kpiSavingsRateEl.textContent = info.savingsRate + '%';
          kpiSavingsRateDeltaEl.textContent = info.savingsRateLabel || 'From recorded cash flow';
        }
      }
      $('kpiEmiCount').textContent = String(info.emiCount);
      $('kpiEmiDelta').textContent = info.emiCount
        ? money(info.emi) + ' per month'
        : 'No active loans';
      $('kpiReturn').textContent = info.portfolioReturn === null
        ? '—'
        : (info.portfolioReturn > 0 ? '+' : '') + info.portfolioReturn + '%';
      $('kpiReturnDelta').textContent = info.invested
        ? money(info.invested) + ' now · ' + money(info.cost) + ' invested'
        : 'No holdings yet';
      const kpiFireEl = $('kpiFireProgress');
      const kpiFireDeltaEl = $('kpiFireDelta');
      if (kpiFireEl) {
        if (info.fireProgress === null) {
          kpiFireEl.textContent = '—';
          kpiFireDeltaEl.textContent = 'Add a money snapshot';
        } else {
          kpiFireEl.textContent = info.fireProgress + '%';
          kpiFireDeltaEl.textContent = info.fireYears != null ? 'Target in ~' + info.fireYears + ' years' : 'Of your FIRE target';
        }
      }
      // Narrative line
      const narrativeEl = $('overviewNarrative');
      if (narrativeEl) {
        const parts = [];
        if (info.savingsRate !== null) parts.push('Saving ' + info.savingsRate + '%');
        else parts.push('Savings rate not available yet');
        if (info.fireProgress !== null && info.fireYears != null) parts.push('FIRE progress ' + info.fireProgress + '% · about ' + info.fireYears + ' years to target');
        else if (info.fireProgress !== null) parts.push('FIRE progress ' + info.fireProgress + '% of target');
        else parts.push('add a money snapshot to see FIRE progress');
        narrativeEl.textContent = parts.join(' · ');
      }

      // Setup checklist (W3)
      const setupEl = $('overviewSetup');
      const nextEl = $('overviewNext');
      if (setupEl) {
        const hasAccount = (accounts || []).length > 0;
        const hasTxn = (transactions || []).some((t) => t && (t.type === 'income' || t.type === 'expense') && Number(t.amount) > 0 && typeof t.date === 'string');
        const hasSnapshot = !!(planSnapshot && planSnapshot.inputs && (planSnapshot.inputs.income != null || planSnapshot.inputs.expenses != null || planSnapshot.inputs.dob));
        const hasGoal = (goals || []).some((g) => g && (g.kind === 'fire' || Number(g.targetAmount) > 0));
        const steps = [
          { key: 'account', done: hasAccount },
          { key: 'transaction', done: hasTxn },
          { key: 'snapshot', done: hasSnapshot },
          { key: 'goal', done: hasGoal }
        ];
        const doneCount = steps.filter((s) => s.done).length;
        const allDone = doneCount === steps.length;
        setupEl.hidden = allDone;
        steps.forEach((s) => {
          const li = setupEl.querySelector('[data-step="' + s.key + '"]');
          if (!li) return;
          li.classList.toggle('is-done', s.done);
          const action = li.querySelector('.setup-step-action');
          if (action) action.hidden = s.done;
        });
        const summary = $('overviewSetupSummary');
        if (summary) summary.textContent = allDone ? 'All set.' : (doneCount + ' of 4 steps done.');
      }
      // "Next on your dashboard" stays useful after setup; it is dismissible
      // with a local, per-tab preference instead of vanishing on completion.
      if (nextEl) {
        let nextDismissed = false;
        try { nextDismissed = sessionStorage.getItem('vm_next_dismissed') === '1'; } catch (e) { nextDismissed = false; }
        nextEl.hidden = nextDismissed;
      }

      const paths = sparkPath(info.trend);
      $('overviewSparkLine').setAttribute('d', paths.line);
      $('overviewSparkArea').setAttribute('d', paths.area);
      $('overviewSpark').setAttribute('aria-label', info.hasHistoryBaseline
        ? 'Net worth across recorded months and the current live value: ' + info.trend
          .map((point) => point.month + ' ' + money(point.value)).join(', ')
        : 'Net worth tracking starts this month; monthly history is saved going forward.');
      renderTrajectory();
      let lastBackup = null;
      try {
        const backups = await DataProvider.listSnapshots({ kind: 'backup' });
        lastBackup = (Array.isArray(backups) ? backups : [])
          .map((b) => String((b && b.exportedAt) || ''))
          .filter(Boolean).sort().pop() || null;
      } catch (e) { lastBackup = null; }
      renderNext(accounts, transactions, now, lastBackup);
    }

    document.addEventListener('vm:transactions-changed', refresh);
    document.addEventListener('vm:holdings-changed', refresh);
    document.addEventListener('vm:backup-recorded', refresh);
    document.addEventListener('vm:records-changed', refresh);
    if (window.VittiCurrency) window.VittiCurrency.onChange(refresh);
    const nextDismiss = $('overviewNextDismiss');
    if (nextDismiss) {
      nextDismiss.addEventListener('click', () => {
        try { sessionStorage.setItem('vm_next_dismissed', '1'); } catch (e) { /* file:// */ }
        const nextEl = $('overviewNext');
        if (nextEl) nextEl.hidden = true;
      });
    }
    await refresh();
  })();
})();
