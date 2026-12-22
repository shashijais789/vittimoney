const lsLean = document.getElementById('lsLean');
  const lsStd = document.getElementById('lsStd');
  const lsFat = document.getElementById('lsFat');
  const swr30 = document.getElementById('swr30');
  const swr325 = document.getElementById('swr325');
  const swr40 = document.getElementById('swr40');
  const viewYear = document.getElementById('viewYear');
  const viewMonth = document.getElementById('viewMonth');

  const curAgeInput = document.getElementById('curAge');
  const retAgeInput = document.getElementById('retAge');
  const expensesInput = document.getElementById('expenses');
  const sipInput = document.getElementById('sip');
  const corpusInput = document.getElementById('corpus');
  const partTimeInput = document.getElementById('partTime');
  const inflInput = document.getElementById('infl');
  const rateInput = document.getElementById('rate');

  const saveBtn = document.getElementById('saveBtn');
  const saveMsg = document.getElementById('saveMsg');
  const calculateBtn = document.getElementById('calculate');
  const errorDiv = document.getElementById('error');
  const noteDiv = document.getElementById('note');
  const resultsDiv = document.getElementById('results');

  const headlineVal = document.getElementById('headlineVal');
  const fireTodayVal = document.getElementById('fireTodayVal');
  const coastVal = document.getElementById('coastVal');
  const baristaRow = document.getElementById('baristaRow');
  const baristaVal = document.getElementById('baristaVal');
  const sipReqVal = document.getElementById('sipReqVal');
  const yearsToFireVal = document.getElementById('yearsToFireVal');

  const sumExpToday = document.getElementById('sumExpToday');
  const sumExpRet = document.getElementById('sumExpRet');
  const sumFire = document.getElementById('sumFire');
  const sumSwr = document.getElementById('sumSwr');
  const sumCorpus = document.getElementById('sumCorpus');
  const sumPct = document.getElementById('sumPct');

  const scheduleSection = document.getElementById('scheduleSection');
  const scheduleBody = document.getElementById('scheduleBody');
  const scheduleCount = document.getElementById('scheduleCount');
  const formulaText = document.getElementById('formulaText');
  const growthChart = document.getElementById('growthChart');
  const chartBox = document.getElementById('chartBox');
  const tooltip = document.getElementById('chartTooltip');
  const swrGrid = document.getElementById('swrGrid');
  const lifeGrid = document.getElementById('lifeGrid');

  let currencySymbol = window.VittiCurrency ? window.VittiCurrency.symbol : '₹';
  let monthlyRows = [];
  let yearRows = [];
  let lastTarget = 0;
  let lastRun = null;

  const LIFESTYLE_MULT = { lean: 0.7, standard: 1.0, fat: 1.5 };
  function lifestyleKey() {
    if (lsLean.checked) return 'lean';
    if (lsFat.checked) return 'fat';
    return 'standard';
  }
  function swrValue() {
    if (swr30.checked) return 3.0;
    if (swr325.checked) return 3.25;
    return 4.0;
  }

  function formatMoney(n) {
    if (window.VittiCurrency) return window.VittiCurrency.format(n);
    if (n == null || isNaN(n)) n = 0;
    const [intPart, decPart] = Math.abs(n).toFixed(2).split('.');
    const last3 = intPart.slice(-3);
    const rest = intPart.slice(0, -3);
    const sign = n < 0 ? '-' : '';
    if (rest) {
      return sign + currencySymbol + rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 + '.' + decPart;
    }
    return sign + currencySymbol + last3 + '.' + decPart;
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

  function fvaf(monthlyRate, months) {
    if (monthlyRate > 0) return (Math.pow(1 + monthlyRate, months) - 1) / monthlyRate * (1 + monthlyRate);
    return months;
  }

  function simulateMonthly(corpus, sip, months, monthlyRate, startAge) {
    let balance = corpus;
    const rows = [];
    for (let m = 1; m <= months; m++) {
      const opening = balance;
      balance += sip;
      balance *= (1 + monthlyRate);
      const age = startAge + (m - 1) / 12;
      rows.push({
        month: m,
        year: Math.ceil(m / 12),
        age: age,
        opening,
        sip,
        invested: sip,
        growth: balance - opening - sip,
        closing: balance
      });
    }
    return rows;
  }

  function aggregateYearly(monthRows, startAge) {
    const rows = [];
    const totalYears = Math.ceil(monthRows.length / 12);
    for (let y = 1; y <= totalYears; y++) {
      const chunk = monthRows.slice((y - 1) * 12, y * 12);
      if (!chunk.length) continue;
      const invested = chunk.reduce((s, r) => s + r.invested, 0);
      const growth = chunk.reduce((s, r) => s + r.growth, 0);
      rows.push({
        year: y,
        age: startAge + (y - 1),
        opening: chunk[0].opening,
        invested,
        growth,
        closing: chunk[chunk.length - 1].closing
      });
    }
    return rows;
  }

  function yearsToFire(corpus, sip, monthlyRate, target) {
    if (corpus >= target) return 0;
    if (sip <= 0 && corpus < target) {
      // only growth
      if (monthlyRate <= 0) return Infinity;
    }
    let balance = corpus;
    for (let m = 1; m <= 1200; m++) {
      balance += sip;
      balance *= (1 + monthlyRate);
      if (balance >= target) return m / 12;
    }
    return Infinity;
  }

  function renderChart(rows, target) {
    const W = 640, H = 260, padL = 64, padR = 16, padT = 20, padB = 34;
    const n = rows.length;
    if (!n) { growthChart.innerHTML = ''; return; }

    const series = rows.map(r => ({ year: r.year, corpus: r.closing }));
    const maxVal = Math.max(target, series[n - 1].corpus, 1) * 1.08;

    const x = i => n === 1 ? padL + (W - padL - padR) / 2 : padL + i * (W - padL - padR) / (n - 1);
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
    const areaPts = 'M' + corpusPts[0] +
      (corpusPts.length > 1 ? ' L' + corpusPts.slice(1).join(' L') : '') +
      ' L' + x(n - 1).toFixed(1) + ',' + (H - padB) +
      ' L' + x(0).toFixed(1) + ',' + (H - padB) + ' Z';

    // target horizontal line
    const ty = y(target);
    const targetLine = '<line x1="' + padL + '" y1="' + ty.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + ty.toFixed(1) + '" stroke="var(--text-muted)" stroke-width="1.6" stroke-dasharray="6 4"/>';
    const targetLabel = '<text class="chart-tick" x="' + (W - padR) + '" y="' + (ty - 6).toFixed(1) + '" text-anchor="end">Target</text>';

    // crossing marker
    let crossMarker = '';
    for (let i = 0; i < n; i++) {
      if (series[i].corpus >= target) {
        crossMarker = '<circle cx="' + x(i) + '" cy="' + y(series[i].corpus) + '" r="5" fill="var(--live-dot)"/>' +
          '<text class="chart-xlabel" x="' + x(i) + '" y="' + (y(series[i].corpus) - 10) + '" text-anchor="middle" fill="var(--live-dot)">FIRE</text>';
        break;
      }
    }

    const points = series.map((s, i) =>
      '<g class="chart-hit" data-vbx="' + x(i).toFixed(1) + '" data-vby="' + y(s.corpus).toFixed(1) + '"' +
        ' data-year="' + s.year + '" data-corpus="' + s.corpus + '" data-pct="' + (target > 0 ? (s.corpus / target * 100) : 0).toFixed(1) + '">' +
        '<circle class="chart-hit-circle" cx="' + x(i) + '" cy="' + y(s.corpus) + '" r="16"/>' +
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
      '<polyline class="chart-line-corpus" points="' + corpusPts.join(' ') + '"/>' +
      targetLine + targetLabel +
      crossMarker + xlabels + points;

    wireChartHover();
  }

  function wireChartHover() {
    const hoverLine = null;
    growthChart.querySelectorAll('.chart-hit').forEach(function (g) {
      g.addEventListener('mouseenter', function () {
        tooltip.innerHTML =
          '<strong>Year ' + g.dataset.year + '</strong><br>' +
          '<span class="tt-corpus">Corpus ' + formatMoney(parseFloat(g.dataset.corpus)) + '</span><br>' +
          '<span class="tt-invested">' + g.dataset.pct + '% of FIRE</span>';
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
      });
    });
  }

  function buildTable() {
    const monthView = viewMonth.checked;
    const rows = monthView ? monthlyRows : yearRows;
    document.getElementById('periodHead').textContent = monthView ? 'Month' : 'Year';
    const curAge = parseFloat(curAgeInput.value) || 0;
    scheduleBody.innerHTML = rows.map(r => {
      const age = monthView ? (curAge + (r.month - 1) / 12) : r.age;
      const pct = lastTarget > 0 ? (r.closing / lastTarget * 100) : 0;
      return '<tr>' +
        '<td>' + (monthView ? r.month : r.year) + '</td>' +
        '<td>' + age.toFixed(1) + '</td>' +
        '<td>' + formatMoney(r.opening) + '</td>' +
        '<td>' + formatMoney(r.invested) + '</td>' +
        '<td>' + formatMoney(r.growth) + '</td>' +
        '<td>' + formatMoney(r.closing) + '</td>' +
        '<td>' + pct.toFixed(1) + '%</td>' +
      '</tr>';
    }).join('');
  }

  function insightCard(label, value, sub, accent) {
    return '<div class="insight-card' + (accent ? ' insight-card-accent' : '') + '">' +
      '<span class="insight-label">' + label + '</span>' +
      '<span class="insight-value">' + value + '</span>' +
      (sub ? '<span class="insight-sub">' + sub + '</span>' : '') +
    '</div>';
  }

  function renderInsights(inflatedAnnual, swr, monthlyExpenses, yearsToRetirement, inflFactor) {
    // SWR sensitivity
    const swrs = [3.0, 3.25, 4.0];
    swrGrid.innerHTML = swrs.map(s => {
      const t = inflatedAnnual / (s / 100);
      const accent = (Math.abs(s - swrValue()) < 0.001);
      return insightCard(s.toFixed(2).replace(/\.00$/, '') + '% withdrawal', formatMoney(t),
        'FIRE number at ' + s + '% SWR', accent);
    }).join('');

    // Lifestyle scenarios
    const mults = [{ k: 'lean', m: 0.7 }, { k: 'standard', m: 1.0 }, { k: 'fat', m: 1.5 }];
    const labels = { lean: 'Lean', standard: 'Standard', fat: 'Fat' };
    lifeGrid.innerHTML = mults.map(({ k, m }) => {
      const ann = monthlyExpenses * 12 * m;
      const inflAnn = ann * inflFactor;
      const t = inflAnn / (swrValue() / 100);
      const accent = (k === lifestyleKey());
      return insightCard(labels[k] + ' FIRE', formatMoney(t),
        (m * 100).toFixed(0) + '% of base expenses', accent);
    }).join('');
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

    const curAge = parseFloat(curAgeInput.value);
    const retAge = parseFloat(retAgeInput.value);
    const expenses = parseFloat(expensesInput.value);
    const sip = parseFloat(sipInput.value) || 0;
    const corpus = parseFloat(corpusInput.value) || 0;
    const partTime = parseFloat(partTimeInput.value) || 0;
    const infl = parseFloat(inflInput.value);
    const rate = parseFloat(rateInput.value);
    const ls = lifestyleKey();
    const mult = LIFESTYLE_MULT[ls];
    const swr = swrValue() / 100;

    if (!curAge || curAge < 1) { errorDiv.textContent = 'Please enter a valid current age.'; return; }
    if (!retAge || retAge <= curAge) { errorDiv.textContent = 'Retirement age must be greater than current age.'; return; }
    if (retAge > 100) { errorDiv.textContent = 'Retirement age is capped at 100.'; return; }
    if (!expenses || expenses <= 0) { errorDiv.textContent = 'Please enter your monthly expenses.'; return; }
    if (isNaN(corpus) || corpus < 0) { errorDiv.textContent = 'Starting corpus cannot be negative.'; return; }
    if (isNaN(sip) || sip < 0) { errorDiv.textContent = 'Monthly investment cannot be negative.'; return; }
    if (isNaN(partTime) || partTime < 0) { errorDiv.textContent = 'Part-time income cannot be negative.'; return; }
    if (isNaN(infl) || infl < 0) { errorDiv.textContent = 'Please enter a valid inflation rate.'; return; }
    if (isNaN(rate) || rate < 0) { errorDiv.textContent = 'Please enter a valid expected return.'; return; }
    if (swr <= 0) { errorDiv.textContent = 'Withdrawal rate must be greater than zero.'; return; }

    const yearsToRetirement = retAge - curAge;
    const months = yearsToRetirement * 12;
    const monthlyRate = rate / 100 / 12;
    const inflFactor = Math.pow(1 + infl / 100, yearsToRetirement);

    // Shared ruleset math keeps the calculator and dashboard in sync.
    const plan = window.VMFinance.fire({
      currentAge: curAge,
      targetAge: retAge,
      monthlyExpenses: expenses,
      currentCorpus: corpus,
      inflation: infl,
      expectedReturn: rate,
      swr: swrValue(),
      lifestyle: ls,
      partTimeIncome: partTime
    });

    const annualExpenses = plan.monthlyExpensesAtToday * 12;
    const inflatedAnnual = plan.monthlyExpensesAtTarget * 12;
    const fireToday = plan.targetToday;
    const fireRet = plan.targetAtRetirement;
    const baristaRet = plan.baristaNumber;
    const coastToday = plan.coastNumber;
    const sipReq = plan.requiredMonthlySip;
    if (sipReq === 0 && corpus > 0) {
      noteDiv.textContent = 'Your current corpus already covers your FIRE number — no further savings needed.';
    }

    // years to fire at current pace
    const ytf = yearsToFire(corpus, sip, monthlyRate, fireRet);

    lastTarget = fireRet;

    // simulate
    monthlyRows = simulateMonthly(corpus, sip, months, monthlyRate, curAge);
    yearRows = aggregateYearly(monthlyRows, curAge);

    // update results
    headlineVal.textContent = formatMoney(fireRet);
    fireTodayVal.textContent = formatMoney(fireToday);
    coastVal.textContent = formatMoney(coastToday);
    if (partTime > 0) {
      baristaRow.style.display = '';
      baristaVal.textContent = formatMoney(baristaRet);
    } else {
      baristaRow.style.display = 'none';
    }
    sipReqVal.textContent = formatMoney(sipReq);
    if (ytf === Infinity) {
      yearsToFireVal.textContent = 'Not reachable';
    } else if (ytf === 0) {
      yearsToFireVal.textContent = 'Already there';
    } else {
      const y = Math.floor(ytf);
      const m = Math.round((ytf - y) * 12);
      yearsToFireVal.textContent = y + ' yrs' + (m > 0 ? ' ' + m + ' mo' : '');
    }

    // summary
    sumExpToday.textContent = formatMoney(annualExpenses);
    sumExpRet.textContent = formatMoney(inflatedAnnual);
    sumFire.textContent = formatMoney(fireRet);
    sumSwr.textContent = swrValue().toFixed(2).replace(/\.00$/, '') + '%';
    sumCorpus.textContent = formatMoney(corpus);
    const pct = fireRet > 0 ? (corpus / fireRet * 100) : 0;
    sumPct.textContent = pct.toFixed(1) + '%';

    // formula
    const Fstr = fvaf(monthlyRate, months).toFixed(2);
    formulaText.innerHTML =
      'Annual expenses = Monthly × 12 × lifestyle multiplier<br>' +
      'Inflated annual (at retirement) = Annual × (1+inflation)^years<br>' +
      'FIRE number = Inflated annual ÷ withdrawal rate<br>' +
      'Coast FIRE = FIRE number ÷ (1+return)^years<br>' +
      (partTime > 0 ? 'Barista FIRE = (Inflated annual − part-time annual) ÷ withdrawal rate<br>' : '') +
      'Monthly SIP needed = (FIRE − corpus × (1+i)^n) ÷ FVAF<br>' +
      '<span style="color:var(--text-faint)">' +
        '<strong>Years to retirement:</strong> ' + yearsToRetirement +
        ' · <strong>Monthly rate i:</strong> ' + (rate / 12).toFixed(3) + '%' +
        ' · <strong>FVAF:</strong> ' + Fstr +
        ' · <strong>Inflation factor:</strong> ' + inflFactor.toFixed(3) +
      '</span>' +
      '<strong class="f-result">FIRE number = ' + formatMoney(fireRet) + '</strong>';

    renderInsights(inflatedAnnual, swrValue(), expenses, yearsToRetirement, inflFactor);
    renderChart(yearRows, fireRet);
    buildTable();

    resultsDiv.classList.add('show');
    scheduleSection.classList.add('show');
    scheduleCount.textContent = yearsToRetirement + ' years · projection to retirement';

    lastRun = {
      tool: 'fire-number',
      inputs: {
        currentAge: curAge,
        targetAge: retAge,
        expenses,
        monthlyInvestment: sip,
        corpus,
        partTimeIncome: partTime,
        inflation: infl,
        expectedReturn: rate,
        swr: swrValue(),
        lifestyle: ls
      },
      outputs: {
        targetAtRetirement: fireRet,
        targetToday: fireToday,
        coastNumber: coastToday,
        baristaNumber: baristaRet,
        requiredMonthlySip: sipReq
      },
      analytics: {
        inputBands: {
          age: window.VMFinance.bandAge(curAge),
          expenses: window.VMFinance.bandMoney(expenses * 12),
          corpus: window.VMFinance.bandMoney(corpus),
          inflation: window.VMFinance.bandPercent(infl),
          expectedReturn: window.VMFinance.bandPercent(rate)
        },
        outputBands: {
          target: window.VMFinance.bandMoney(fireRet),
          requiredSip: window.VMFinance.bandMoney(sipReq * 12)
        }
      }
    };

  }

  function saveToStorage() {
    const data = {
      curAge: curAgeInput.value,
      retAge: retAgeInput.value,
      expenses: expensesInput.value,
      sip: sipInput.value,
      corpus: corpusInput.value,
      partTime: partTimeInput.value,
      infl: inflInput.value,
      rate: rateInput.value,
      lifestyle: lifestyleKey(),
      swr: swrValue()
    };
    localStorage.setItem('fireCalc', JSON.stringify(data));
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
    const raw = localStorage.getItem('fireCalc');
    if (!raw) return false;
    try {
      const d = JSON.parse(raw);
      if (d.curAge) curAgeInput.value = d.curAge;
      if (d.retAge) retAgeInput.value = d.retAge;
      if (d.expenses) expensesInput.value = d.expenses;
      if (d.sip) sipInput.value = d.sip;
      if (d.corpus) corpusInput.value = d.corpus;
      if (d.partTime) partTimeInput.value = d.partTime;
      if (d.infl) inflInput.value = d.infl;
      if (d.rate) rateInput.value = d.rate;
      if (d.lifestyle === 'lean') lsLean.checked = true;
      else if (d.lifestyle === 'fat') lsFat.checked = true;
      else lsStd.checked = true;
      if (d.swr === 3.0) swr30.checked = true;
      else if (d.swr === 3.25) swr325.checked = true;
      else swr40.checked = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  function recompute() {
    if (resultsDiv.classList.contains('show')) runCalculation();
  }

  lsLean.addEventListener('change', () => { recompute(); });
  lsStd.addEventListener('change', () => { recompute(); });
  lsFat.addEventListener('change', () => { recompute(); });
  swr30.addEventListener('change', () => { recompute(); });
  swr325.addEventListener('change', () => { recompute(); });
  swr40.addEventListener('change', () => { recompute(); });
  viewYear.addEventListener('change', () => { buildTable(); });
  viewMonth.addEventListener('change', () => { buildTable(); });
  calculateBtn.addEventListener('click', runCalculation);
  if (window.VMCalcShare) {
    window.VMCalcShare.attachSave({
      buttonId: 'saveBtn',
      statusId: 'planStatus',
      calculate: runCalculation,
      saveLocal: saveToStorage,
      showSaved,
      getRun: () => lastRun,
      savedMessage: 'Saved to your dashboard. Use “Apply to my plan” to update assumptions.'
    });
    window.VMCalcShare.attachApply({
      buttonId: 'applyToPlan',
      statusId: 'planStatus',
      getRun: () => lastRun
    });
  } else {
    saveBtn.addEventListener('click', () => { saveToStorage(); showSaved(); });
  }

  if (!loadFromStorage()) {
    // defaults already set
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
    formSummary.innerHTML = `
      <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:12px">
        <div><strong>FIRE number (at retirement):</strong> ${headlineVal.textContent}</div>
        <div><strong>FIRE number (today):</strong> ${fireTodayVal.textContent}</div>
        <div><strong>Coast FIRE:</strong> ${coastVal.textContent}</div>
        <div><strong>Monthly SIP required:</strong> ${sipReqVal.textContent}</div>
        <div><strong>Current age:</strong> ${curAgeInput.value}</div>
        <div><strong>Retire at:</strong> ${retAgeInput.value}</div>
        <div><strong>Monthly expenses:</strong> ${formatMoney(parseFloat(expensesInput.value))}</div>
        <div><strong>Inflation:</strong> ${inflInput.value}%</div>
        <div><strong>Return:</strong> ${rateInput.value}%</div>
        <div><strong>Withdrawal rate:</strong> ${swrValue()}%</div>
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
