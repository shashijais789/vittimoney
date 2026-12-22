const dirGoal = document.getElementById('dirGoal');
  const dirSip = document.getElementById('dirSip');
  const inflOff = document.getElementById('inflOff');
  const inflOn = document.getElementById('inflOn');
  const viewYear = document.getElementById('viewYear');
  const viewMonth = document.getElementById('viewMonth');
  const goalInput = document.getElementById('goal');
  const sipInput = document.getElementById('sip');
  const corpusInput = document.getElementById('corpus');
  const yearsInput = document.getElementById('years');
  const rateInput = document.getElementById('rate');
  const inflInput = document.getElementById('inflRate');
  const saveBtn = document.getElementById('saveBtn');
  const saveMsg = document.getElementById('saveMsg');
  const calculateBtn = document.getElementById('calculate');
  const errorDiv = document.getElementById('error');
  const noteDiv = document.getElementById('note');
  const resultsDiv = document.getElementById('results');
  const headlineLabel = document.getElementById('headlineLabel');
  const headlineVal = document.getElementById('headlineVal');
  const extraRow = document.getElementById('extraRow');
  const extraLabel = document.getElementById('extraLabel');
  const extraVal = document.getElementById('extraVal');
  const investedResult = document.getElementById('investedResult');
  const growthResult = document.getElementById('growthResult');
  const scheduleSection = document.getElementById('scheduleSection');
  const scheduleBody = document.getElementById('scheduleBody');
  const scheduleCount = document.getElementById('scheduleCount');
  const sumInvested = document.getElementById('sumInvested');
  const sumGrowth = document.getElementById('sumGrowth');
  const sumCorpus = document.getElementById('sumCorpus');
  const formulaText = document.getElementById('formulaText');
  const growthChart = document.getElementById('growthChart');
  const chartBox = document.getElementById('chartBox');
  const tooltip = document.getElementById('chartTooltip');

  let currencySymbol = window.VittiCurrency ? window.VittiCurrency.symbol : '₹';
  let monthlyRows = [];
  let yearRows = [];
  let lastRun = null;

  function formatMoney(n) {
    if (window.VittiCurrency) return window.VittiCurrency.format(n, { digits: 0 });
    if (n == null || isNaN(n)) n = 0;
    const [intPart, decPart] = n.toFixed(2).split('.');
    const last3 = intPart.slice(-3);
    const rest = intPart.slice(0, -3);
    if (rest) {
      return currencySymbol + rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 + '.' + decPart;
    }
    return currencySymbol + last3 + '.' + decPart;
  }

  function compact(n) {
    if (n == null || isNaN(n)) n = 0;
    const chop = v => v.toFixed(1).replace(/\.0$/, '');
    if (currencySymbol === '₹') {
      if (n >= 1e7) return chop(n / 1e7) + 'Cr';
      if (n >= 1e5) return chop(n / 1e5) + 'L';
      if (n >= 1e3) return chop(n / 1e3) + 'k';
      return Math.round(n).toString();
    }
    if (n >= 1e6) return chop(n / 1e6) + 'M';
    if (n >= 1e3) return chop(n / 1e3) + 'k';
    return Math.round(n).toString();
  }

  function syncDirection() {
    const goalMode = dirGoal.checked;
    goalInput.closest('.form-group').style.display = goalMode ? '' : 'none';
    sipInput.closest('.form-group').style.display = goalMode ? 'none' : '';
  }

  function syncInflation() {
    inflInput.closest('.form-group').style.display = inflOn.checked ? '' : 'none';
  }

  function simulateMonthly(corpus, sip, months, monthlyRate) {
    let balance = corpus;
    const rows = [];
    for (let m = 1; m <= months; m++) {
      const opening = balance;
      balance += sip;
      balance *= (1 + monthlyRate);
      rows.push({
        month: m,
        year: Math.ceil(m / 12),
        opening,
        sip,
        invested: sip,
        growth: balance - opening - sip,
        closing: balance
      });
    }
    return rows;
  }

  function aggregateYearly(monthRows) {
    const rows = [];
    for (let y = 1; y <= Math.ceil(monthRows.length / 12); y++) {
      const chunk = monthRows.slice((y - 1) * 12, y * 12);
      if (!chunk.length) continue;
      const invested = chunk.reduce((s, r) => s + r.invested, 0);
      const growth = chunk.reduce((s, r) => s + r.growth, 0);
      rows.push({
        year: y,
        opening: chunk[0].opening,
        sip: chunk[0].sip,
        invested,
        growth,
        closing: chunk[chunk.length - 1].closing
      });
    }
    return rows;
  }

  function fvaf(monthlyRate, months) {
    if (monthlyRate > 0) return (Math.pow(1 + monthlyRate, months) - 1) / monthlyRate * (1 + monthlyRate);
    return months;
  }

  function renderFormula(goalMode, goal, goalEff, corpus, monthlySip, years, rate, inflEnabled, infl, finalCorpus) {
    const months = years * 12;
    const i = rate / 100 / 12;
    const F = fvaf(i, months).toFixed(2);
    const inflTerm = inflEnabled
      ? 'Goal × (1+inflation)^' + years
      : 'Goal';
    const vals = [
      inflEnabled ? '<strong>Goal:</strong> ' + formatMoney(goal) + ' × (1+' + infl + '%)^' + years + ' = ' + formatMoney(goalEff) : null,
      '<strong>Starting corpus:</strong> ' + formatMoney(corpus),
      '<strong>Monthly rate i:</strong> 1 + ' + rate + '% ÷ 12 = ' + (rate / 12).toFixed(2) + '%',
      '<strong>Months n:</strong> ' + years + ' × 12 = ' + months,
      '<strong>FVAF:</strong> = ' + F
    ].filter(Boolean);

    if (goalMode) {
      formulaText.innerHTML =
        'Monthly SIP = (' + inflTerm + ' − Starting × (1+i)^n) ÷ FVAF<br>' +
        'FVAF = ((1+i)^n − 1) ÷ i × (1+i)<br>' +
        '<span style="color:var(--text-faint)">' + vals.join(' · ') + '</span>' +
        '<strong class="f-result">Monthly SIP = ' + formatMoney(monthlySip) + '</strong>';
    } else {
      formulaText.innerHTML =
        'Corpus = Starting × (1+i)^n + Monthly SIP × FVAF<br>' +
        'FVAF = ((1+i)^n − 1) ÷ i × (1+i)<br>' +
        '<span style="color:var(--text-faint)">' + vals.join(' · ') + '</span>' +
        '<strong class="f-result">Projected Corpus = ' + formatMoney(finalCorpus) + '</strong>';
    }
  }

  function renderChart(rows) {
    const W = 640, H = 260, padL = 64, padR = 16, padT = 20, padB = 34;
    const n = rows.length;
    if (!n) { growthChart.innerHTML = ''; return; }

    let cum = 0;
    const series = rows.map(r => {
      cum += r.invested;
      return { year: r.year, corpus: r.closing, invested: cum };
    });
    const maxVal = Math.max(series[n - 1].corpus, series[n - 1].invested) * 1.06;

    const x = i => n === 1
      ? padL + (W - padL - padR) / 2
      : padL + i * (W - padL - padR) / (n - 1);
    const y = v => padT + (H - padT - padB) * (1 - v / maxVal);

    let grid = '', ticks = '';
    for (let t = 0; t <= 4; t++) {
      const val = maxVal * t / 4;
      const yy = y(val);
      grid += '<line class="chart-grid" x1="' + padL + '" y1="' + yy + '" x2="' + (W - padR) + '" y2="' + yy + '"/>';
      ticks += '<text class="chart-tick" x="' + (padL - 8) + '" y="' + (yy + 4) + '" text-anchor="end">' + compact(val) + '</text>';
    }

    const step = Math.max(1, Math.ceil(n / 8));
    let xlabels = '';
    for (let i = 0; i < n; i++) {
      if (i % step === 0 || i === n - 1) {
        xlabels += '<text class="chart-xlabel" x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="middle">Yr ' + series[i].year + '</text>';
      }
    }

    const corpusPts = series.map((s, i) => x(i).toFixed(1) + ',' + y(s.corpus).toFixed(1));
    const investPts = series.map((s, i) => x(i).toFixed(1) + ',' + y(s.invested).toFixed(1)).join(' ');
    const ps = corpusPts;
    const areaPts = 'M' + ps[0] +
      (ps.length > 1 ? ' L' + ps.slice(1).join(' L') : '') +
      ' L' + x(n - 1).toFixed(1) + ',' + (H - padB) +
      ' L' + x(0).toFixed(1) + ',' + (H - padB) + ' Z';

    const points = series.map((s, i) =>
      '<g class="chart-hit" data-vbx="' + x(i).toFixed(1) + '" data-vby="' + y(s.corpus).toFixed(1) + '"' +
        ' data-year="' + s.year + '" data-invested="' + s.invested + '" data-corpus="' + s.corpus + '">' +
        '<circle class="chart-hit-circle" cx="' + x(i) + '" cy="' + y(s.corpus) + '" r="16"/>' +
        '<circle class="chart-point-invested" cx="' + x(i) + '" cy="' + y(s.invested) + '" r="3"/>' +
        '<circle class="chart-point" cx="' + x(i) + '" cy="' + y(s.corpus) + '" r="3.5"/>' +
      '</g>'
    ).join('');

    growthChart.innerHTML =
      '<defs><linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="var(--accent)" stop-opacity="0.22"/>' +
        '<stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/>' +
      '</linearGradient></defs>' +
      grid + ticks +
      '<path class="chart-area-corpus" d="' + areaPts + '"/>' +
      '<polyline class="chart-line-invested" points="' + investPts + '"/>' +
      '<polyline class="chart-line-corpus" points="' + corpusPts.join(' ') + '"/>' +
      '<line class="chart-hover-line" id="chartHoverLine" x1="0" y1="' + padT + '" x2="0" y2="' + (H - padB) + '"/>' +
      xlabels +
      points;

    wireChartHover();
  }

  function wireChartHover() {
    const hoverLine = growthChart.querySelector('#chartHoverLine');
    tooltip.style.display = 'none';
    growthChart.querySelectorAll('.chart-hit').forEach(function (g) {
      g.addEventListener('mouseenter', function () {
        hoverLine.setAttribute('x1', g.dataset.vbx);
        hoverLine.setAttribute('x2', g.dataset.vbx);
        hoverLine.style.opacity = '0.75';
        tooltip.innerHTML =
          '<strong>Year ' + g.dataset.year + '</strong><br>' +
          '<span class="tt-invested">Invested ' + formatMoney(parseFloat(g.dataset.invested)) + '</span><br>' +
          '<span class="tt-corpus">Corpus ' + formatMoney(parseFloat(g.dataset.corpus)) + '</span>';
        tooltip.style.display = 'block';
      });
      g.addEventListener('mousemove', function (e) {
        const box = chartBox.getBoundingClientRect();
        const mx = e.clientX - box.left;
        const my = e.clientY - box.top;
        let tx = mx + 16;
        let ty = my - tooltip.offsetHeight - 12;
        if (ty < 4) ty = my + 16;
        if (tx + tooltip.offsetWidth > box.width - 4) tx = mx - tooltip.offsetWidth - 16;
        tooltip.style.left = Math.max(4, tx) + 'px';
        tooltip.style.top = Math.max(4, ty) + 'px';
      });
      g.addEventListener('mouseleave', function () {
        tooltip.style.display = 'none';
        hoverLine.style.opacity = '0';
      });
    });
  }

  function renderTable() {
    const monthView = viewMonth.checked;
    const rows = monthView ? monthlyRows : yearRows;
    document.getElementById('periodHead').textContent = monthView ? 'Month' : 'Year';

    scheduleBody.innerHTML = rows.map(r =>
      '<tr>' +
        '<td>' + (monthView ? r.month : r.year) + '</td>' +
        '<td>' + formatMoney(r.opening) + '</td>' +
        '<td>' + formatMoney(r.sip) + '</td>' +
        '<td>' + formatMoney(r.invested) + '</td>' +
        '<td>' + formatMoney(r.growth) + '</td>' +
        '<td>' + formatMoney(r.closing) + '</td>' +
      '</tr>').join('');
  }

  function runCalculation() {
    // A new run starts clean: on a validation error the previous figures must
    // not stay on screen next to the message.
    resultsDiv.classList.remove('show');
    const staleSchedule = document.getElementById('scheduleSection');
    if (staleSchedule) staleSchedule.classList.remove('show');
    errorDiv.textContent = '';
    noteDiv.textContent = '';
    lastRun = null;

    const goalMode = dirGoal.checked;
    const goal = parseFloat(goalInput.value);
    const sip = parseFloat(sipInput.value);
    const corpus = parseFloat(corpusInput.value) || 0;
    const years = parseInt(yearsInput.value, 10);
    const rate = parseFloat(rateInput.value);
    const inflEnabled = inflOn.checked;
    const infl = inflEnabled ? parseFloat(inflInput.value) : 0;

    if (goalMode && (!goal || goal <= 0)) {
      errorDiv.textContent = 'Please enter a goal amount.';
      return;
    }
    if (!goalMode && (!sip || sip <= 0)) {
      errorDiv.textContent = 'Please enter a monthly SIP amount.';
      return;
    }
    if (isNaN(corpus) || corpus < 0) {
      errorDiv.textContent = 'Starting corpus cannot be negative.';
      return;
    }
    if (!years || years < 1) {
      errorDiv.textContent = 'Please enter a valid time horizon.';
      return;
    }
    if (years > 60) {
      errorDiv.textContent = 'Time horizon is capped at 60 years.';
      return;
    }
    if (!window.VMFinance.validRate(rateInput.value)) {
      errorDiv.textContent = 'Please enter a valid expected return.';
      return;
    }
    if (inflEnabled && !window.VMFinance.validRate(inflInput.value)) {
      errorDiv.textContent = 'Please enter a valid inflation rate.';
      return;
    }

    const months = years * 12;
    const monthlyRate = rate / 100 / 12;
    const inflFactor = inflEnabled ? Math.pow(1 + infl / 100, years) : null;
    const goalEff = goalMode && inflFactor ? goal * inflFactor : (goalMode ? goal : null);

    let monthlySip;
    let projected;

    if (goalMode) {
      monthlySip = window.VMFinance.sipRequired({
        target: goalEff,
        corpus,
        months,
        annualRate: rate
      }).monthlySip;
      if (monthlySip === 0 && corpus > 0) {
        noteDiv.textContent = 'Your starting corpus already grows past this goal — no further SIP needed.';
      }
      projected = window.VMFinance.sipFV({
        corpus,
        monthlySip,
        months,
        annualRate: rate
      });
      headlineLabel.textContent = 'Monthly SIP Required';
      headlineVal.textContent = formatMoney(monthlySip);
      extraLabel.textContent = inflEnabled ? 'Infl-Adjusted Goal' : 'Goal Amount';
      extraVal.textContent = formatMoney(goalEff);
      extraRow.style.display = '';
      scheduleCount.textContent = years + ' years · SIP to reach goal';
    } else {
      monthlySip = sip;
      projected = window.VMFinance.sipFV({
        corpus,
        monthlySip,
        months,
        annualRate: rate
      });
      headlineLabel.textContent = 'Projected Corpus';
      if (inflEnabled) {
        extraLabel.textContent = "Today's Value";
        extraVal.textContent = '';
        extraRow.style.display = '';
      } else {
        extraRow.style.display = 'none';
      }
      scheduleCount.textContent = years + ' years · fixed monthly SIP';
    }

    const finalCorpus = projected.futureValue;
    const totalInvested = projected.invested;
    const growth = projected.growth;

    monthlyRows = simulateMonthly(corpus, monthlySip, months, monthlyRate);
    yearRows = aggregateYearly(monthlyRows);

    if (!goalMode && inflEnabled) {
      extraVal.textContent = formatMoney(finalCorpus / inflFactor);
    }

    investedResult.textContent = formatMoney(totalInvested);
    growthResult.textContent = formatMoney(growth);
    sumInvested.textContent = formatMoney(totalInvested);
    sumGrowth.textContent = formatMoney(growth);
    sumCorpus.textContent = formatMoney(finalCorpus);

    renderFormula(goalMode, goal, goalEff, corpus, monthlySip, years, rate, inflEnabled, infl, finalCorpus);
    renderChart(yearRows);
    renderTable();

    lastRun = {
      tool: 'sip-goal',
      inputs: {
        direction: goalMode ? 'goal' : 'sip',
        target: goalMode ? goalEff : 0,
        monthlySip,
        corpus,
        months,
        annualRate: rate,
        inflation: inflEnabled ? infl : 0
      },
      outputs: {
        futureValue: finalCorpus,
        invested: totalInvested,
        growth
      },
      analytics: {
        inputBands: {
          target: window.VMFinance.bandMoney(goalMode ? goalEff : 0),
          monthlySip: window.VMFinance.bandMoney(monthlySip * 12),
          corpus: window.VMFinance.bandMoney(corpus),
          horizon: String(years) + '+',
          expectedReturn: window.VMFinance.bandPercent(rate)
        },
        outputBands: {
          corpus: window.VMFinance.bandMoney(finalCorpus),
          growth: window.VMFinance.bandMoney(growth)
        }
      }
    };

    resultsDiv.classList.add('show');
    scheduleSection.classList.add('show');
  }

  function saveToStorage() {
    const data = {
      direction: dirGoal.checked ? 'goal' : 'sip',
      goal: goalInput.value,
      sip: sipInput.value,
      corpus: corpusInput.value,
      years: yearsInput.value,
      rate: rateInput.value,
      inflation: inflOn.checked ? 'on' : 'off',
      inflRate: inflInput.value
    };
    localStorage.setItem('sipCalc', JSON.stringify(data));
  }

  function showSaved() {
    saveMsg.classList.add('show');
    setTimeout(() => saveMsg.classList.remove('show'), 2000);
  }

  function updateCurrencySuffixes() {
    document.querySelectorAll('.input-suffix.cur-suffix').forEach(el => {
      el.dataset.suffix = currencySymbol;
    });
  }

  if (window.VittiCurrency) {
    window.VittiCurrency.onChange(function () {
      currencySymbol = window.VittiCurrency.symbol;
      updateCurrencySuffixes();
      recompute();
    });
  }
  updateCurrencySuffixes();

  function loadFromStorage() {
    const raw = localStorage.getItem('sipCalc');
    if (!raw) return false;
    try {
      const d = JSON.parse(raw);
      if (d.goal) goalInput.value = d.goal;
      if (d.sip) sipInput.value = d.sip;
      if (d.corpus) corpusInput.value = d.corpus;
      if (d.years) yearsInput.value = d.years;
      if (d.rate) rateInput.value = d.rate;
      if (d.inflation === 'on') inflOn.checked = true;
      else inflOff.checked = true;
      if (d.inflRate) inflInput.value = d.inflRate;
      if (d.direction === 'sip') dirSip.checked = true;
      else dirGoal.checked = true;
      syncDirection();
      syncInflation();
      return true;
    } catch (e) {
      return false;
    }
  }

  function recompute() {
    if (resultsDiv.classList.contains('show')) runCalculation();
  }

  dirGoal.addEventListener('change', () => { syncDirection(); recompute(); });
  dirSip.addEventListener('change', () => { syncDirection(); recompute(); });
  inflOn.addEventListener('change', () => { syncInflation(); recompute(); });
  inflOff.addEventListener('change', () => { syncInflation(); recompute(); });
  viewYear.addEventListener('change', () => { renderTable(); updateCountSuffix(); });
  viewMonth.addEventListener('change', () => { renderTable(); updateCountSuffix(); });
  calculateBtn.addEventListener('click', runCalculation);
  if (window.VMCalcShare) {
    window.VMCalcShare.attachSave({
      buttonId: 'saveBtn',
      statusId: 'planStatus',
      calculate: runCalculation,
      saveLocal: saveToStorage,
      showSaved,
      getRun: () => lastRun,
      savedMessage: 'Saved to your dashboard. Use “Apply to my plan” to add this SIP.'
    });
    window.VMCalcShare.attachApply({
      buttonId: 'applyToPlan',
      statusId: 'planStatus',
      getRun: () => lastRun
    });
  } else {
    saveBtn.addEventListener('click', () => { saveToStorage(); showSaved(); });
  }

  function updateCountSuffix() {
    if (!scheduleSection.classList.contains('show')) return;
    const goalMode = dirGoal.checked;
    scheduleCount.textContent = yearRows.length + ' years · ' +
      (viewMonth.checked ? 'month-wise rows' : (goalMode ? 'SIP to reach goal' : 'fixed monthly SIP'));
  }

  if (!loadFromStorage()) {
    syncDirection();
    syncInflation();
  }

  // Show a result for the pre-filled (or restored) inputs straight away, so
  // the first visit is never an empty card. Invalid inputs simply show their
  // inline error, exactly as a Calculate click would.
  resultsDiv.dataset.vmAuto = '1';
  runCalculation();
  setTimeout(() => { delete resultsDiv.dataset.vmAuto; }, 0);

  document.getElementById('downloadPdf').addEventListener('click', () => {
    const existing = document.querySelector('.print-only');
    if (existing) existing.remove();

    const wrap = document.querySelector('.schedule-wrap');
    wrap.style.maxHeight = 'none';
    wrap.style.overflow = 'visible';

    const printContainer = document.getElementById('scheduleSection').cloneNode(true);
    printContainer.classList.add('print-only');

    const formSummary = document.createElement('div');
    formSummary.style.cssText = 'padding:0 0 16px 0;font-family:sans-serif;font-size:13px;color:#333';
    const goalModeNow = dirGoal.checked;
    const directionLabel = goalModeNow ? 'Goal Amount' : 'Monthly SIP';
    const directionValue = goalModeNow ? goalInput.value : sipInput.value;
    formSummary.innerHTML = `
      <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:12px">
        <div><strong>${headlineLabel.textContent}:</strong> ${headlineVal.textContent}</div>
        <div><strong>${directionLabel}:</strong> ${formatMoney(parseFloat(directionValue))}</div>
        <div><strong>Starting Corpus:</strong> ${formatMoney(parseFloat(corpusInput.value) || 0)}</div>
        <div><strong>Horizon:</strong> ${yearsInput.value} yrs</div>
        <div><strong>Expected Return:</strong> ${rateInput.value}%</div>
        ${inflOn.checked ? '<div><strong>Inflation:</strong> ' + inflInput.value + '%</div>' : ''}
      </div>
    `;
    printContainer.prepend(formSummary);

    document.body.appendChild(printContainer);

    setTimeout(() => {
      window.print();
      document.body.removeChild(printContainer);
      wrap.style.maxHeight = '';
      wrap.style.overflow = '';
    }, 100);
  });
