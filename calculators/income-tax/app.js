const empSalaried = document.getElementById('empSalaried');
  const empSelf = document.getElementById('empSelf');
  const gross = document.getElementById('gross');
  const basic = document.getElementById('basic');
  const hra = document.getElementById('hra');
  const allow = document.getElementById('allow');
  const lta = document.getElementById('lta');
  const bonus = document.getElementById('bonus');
  const other = document.getElementById('other');
  const rent = document.getElementById('rent');
  const hraExempt = document.getElementById('hraExempt');
  const cityMetro = document.getElementById('cityMetro');
  const cityNonmetro = document.getElementById('cityNonmetro');
  const d80c = document.getElementById('d80c');
  const nps = document.getElementById('nps');
  const health = document.getElementById('health');
  const homeLoan = document.getElementById('homeLoan');
  const eduLoan = document.getElementById('eduLoan');
  const donation = document.getElementById('donation');
  const savingsInt = document.getElementById('savingsInt');
  const otherDed = document.getElementById('otherDed');
  const rentLabel = document.getElementById('rentLabel');
  const rentGroup = document.getElementById('rentGroup');
  const hraExemptGroup = document.getElementById('hraExemptGroup');
  const cityGroup = document.getElementById('cityGroup');
  const saveBtn = document.getElementById('saveBtn');
  const saveMsg = document.getElementById('saveMsg');
  const calculateBtn = document.getElementById('calculate');
  const errorDiv = document.getElementById('error');
  const noteDiv = document.getElementById('note');
  const resultsDiv = document.getElementById('results');
  const headlineLabel = document.getElementById('headlineLabel');
  const headlineVal = document.getElementById('headlineVal');
  const extraLabel = document.getElementById('extraLabel');
  const extraVal = document.getElementById('extraVal');
  const inhandNew = document.getElementById('inhandNew');
  const inhandOld = document.getElementById('inhandOld');
  const recNote = document.getElementById('recNote');
  const taxOldBox = document.getElementById('taxOldBox');
  const taxNewBox = document.getElementById('taxNewBox');
  const totalOldBox = document.getElementById('totalOldBox');
  const totalNewBox = document.getElementById('totalNewBox');
  const cmpBody = document.getElementById('cmpBody');
  const scheduleSection = document.getElementById('scheduleSection');
  const scheduleCount = document.getElementById('scheduleCount');
  const growthChart = document.getElementById('growthChart');
  const chartBox = document.getElementById('chartBox');
  const tooltip = document.getElementById('chartTooltip');
  const formulaText = document.getElementById('formulaText');

  let currencySymbol = window.VittiCurrency ? window.VittiCurrency.symbol : '₹';
  let lastRun = null;

  // Slabs, surcharge, rebate and deduction caps live in VMFinance rulesets so
  // the calculator and dashboard always use the same baseline.
  function formatMoney(n) {
    if (window.VittiCurrency) return window.VittiCurrency.format(n, { digits: 0 });
    n = Math.round(n);
    const neg = n < 0;
    n = Math.abs(n);
    const s = n.toString();
    let out;
    if (s.length <= 3) out = s;
    else {
      const last3 = s.slice(-3);
      let rest = s.slice(0, -3);
      rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
      out = rest + ',' + last3;
    }
    return (neg ? '-' : '') + currencySymbol + out;
  }

  function compact(v) {
    v = Math.round(v);
    const s = currencySymbol;
    if (v >= 10000000) return s + (v / 10000000).toFixed(1).replace(/\.0$/, '') + 'Cr';
    if (v >= 100000) return s + (v / 100000).toFixed(1).replace(/\.0$/, '') + 'L';
    if (v >= 1000) return s + (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return s + v;
  }

  function autoHRA() {
    const b = (parseFloat(basic.value) || 0) * 12;
    const h = (parseFloat(hra.value) || 0) * 12;
    const r = (parseFloat(rent.value) || 0) * 12;
    const pct = cityMetro.checked ? 0.5 : 0.4;
    return Math.max(0, Math.round(Math.min(h, Math.max(0, r - 0.1 * b), pct * b)));
  }

  let restoring = false;
  function liveHRA() {
    if (restoring) return;
    if (document.activeElement === hraExempt) return;
    if (hraExempt.dataset.userSet === '1') return;
    hraExempt.value = autoHRA();
  }

  function deriveFromGross() {
    const g = parseFloat(gross.value);
    if (isNaN(g) || g <= 0) return;
    basic.value = Math.round(g * 0.40 / 12);
    hra.value = Math.round(g * 0.20 / 12);
    allow.value = Math.round(g * 0.35 / 12);
    lta.value = Math.round(g * 0.05);
    delete hraExempt.dataset.userSet;
    liveHRA();
  }

  function syncEmployment() {
    const self = empSelf.checked;
    rentLabel.style.display = self ? 'none' : '';
    rentGroup.style.display = self ? 'none' : '';
    hraExemptGroup.style.display = self ? 'none' : '';
    cityGroup.style.display = self ? 'none' : '';
    if (self) {
      noteDiv.textContent = 'Self-employed: standard deduction not applicable. HRA and salaried deductions are excluded — treat this as an estimate.';
      hraExempt.value = 0;
    } else {
      noteDiv.textContent = '';
      liveHRA();
    }
  }

  function updateCurrencySuffixes() {
    document.querySelectorAll('.input-suffix.cur-suffix').forEach(el => {
      el.dataset.suffix = currencySymbol;
    });
  }

  function runCalculation() {
    // A new run starts clean: on a validation error the previous figures must
    // not stay on screen next to the message.
    resultsDiv.classList.remove('show');
    const staleSchedule = document.getElementById('scheduleSection');
    if (staleSchedule) staleSchedule.classList.remove('show');
    errorDiv.textContent = '';
    [basic, other].forEach(function (el) { el.removeAttribute('aria-invalid'); });
    recNote.textContent = '';
    lastRun = null;
    const salaried = empSalaried.checked;

    const basicAnn = (parseFloat(basic.value) || 0) * 12;
    const hraAnn = (parseFloat(hra.value) || 0) * 12;
    const allowAnn = (parseFloat(allow.value) || 0) * 12;
    const ltaAnn = parseFloat(lta.value) || 0;
    const bonusAnn = parseFloat(bonus.value) || 0;
    const otherAnn = parseFloat(other.value) || 0;
    const grossSalary = basicAnn + hraAnn + allowAnn + ltaAnn + bonusAnn;
    const gti = grossSalary + otherAnn;

    if (gti <= 0) {
      errorDiv.textContent = 'Enter your basic salary or other taxable income.';
      [basic, other].forEach(function (el) { el.setAttribute('aria-invalid', 'true'); });
      return;
    }

    const hraExemption = salaried ? (parseFloat(hraExempt.value) || 0) : 0;
    const rules = window.VMFinance.getRuleset();
    const deductions = {
      sec80c: parseFloat(d80c.value) || 0,
      nps80ccd1b: parseFloat(nps.value) || 0,
      sec80d: parseFloat(health.value) || 0,
      homeLoanInterest: parseFloat(homeLoan.value) || 0,
      educationLoan: parseFloat(eduLoan.value) || 0,
      donation: parseFloat(donation.value) || 0,
      savingsInterest: parseFloat(savingsInt.value) || 0,
      otherDeductions: parseFloat(otherDed.value) || 0,
      hraExemption
    };

    // One ruleset drives both regimes here and on the dashboard.
    const result = window.VMFinance.tax({
      annualIncome: gti,
      salaried,
      deductions,
      regime: 'auto'
    });
    const oldR = result.old;
    const newR = result.new;
    const totalDeductions = result.deductionsUsed;
    const stdOld = salaried ? rules.standardDeductionOld : 0;
    const stdNew = salaried ? rules.standardDeductionNew : 0;

    headlineLabel.textContent = 'New Regime Tax';
    headlineVal.textContent = formatMoney(newR.total);
    extraLabel.textContent = 'Old Regime Tax';
    extraVal.textContent = formatMoney(oldR.total);
    inhandNew.textContent = formatMoney((gti - newR.total) / 12);
    inhandOld.textContent = formatMoney((gti - oldR.total) / 12);

    if (oldR.total < newR.total) {
      recNote.textContent = 'You save ' + formatMoney(newR.total - oldR.total) + '/yr with the Old Regime.';
    } else if (newR.total < oldR.total) {
      recNote.textContent = 'You save ' + formatMoney(oldR.total - newR.total) + '/yr with the New Regime.';
    } else {
      recNote.textContent = 'Both regimes give the same tax.';
    }

    taxOldBox.textContent = formatMoney(oldR.taxable);
    taxNewBox.textContent = formatMoney(newR.taxable);
    totalOldBox.textContent = formatMoney(oldR.total);
    totalNewBox.textContent = formatMoney(newR.total);

    formulaText.innerHTML =
      'Tax = Σ (slab income × rate) − 87A rebate + surcharge + 4% cess<br>' +
      '<span style="color:var(--text-faint)">Old: GTI − HRA exempt − ' + formatMoney(stdOld) + ' std − deductions · New: GTI − ' + formatMoney(stdNew) + ' std only</span>' +
      '<strong class="f-result">You save ' + formatMoney(Math.abs(oldR.total - newR.total)) + '/yr with the ' + (oldR.total <= newR.total ? 'Old' : 'New') + ' Regime</strong>';

    renderChart(oldR, newR);
    renderCompare(oldR, newR, gti, hraExemption, totalDeductions, stdOld, stdNew, salaried);
    scheduleCount.textContent = 'Old vs New · ' +
      (salaried ? 'salaried' : 'self-employed') + ' · ' + rules.asOf;

    const rulesNote = rules.note || rules.asOf + ' ruleset. Verify before filing.';
    const selfNote = salaried ? '' :
      'Self-employed: standard deduction is not applicable. ';
    noteDiv.textContent = selfNote + rulesNote;

    lastRun = {
      tool: 'income-tax',
      ruleset: rules.id,
      inputs: {
        monthlyIncome: gti / 12,
        annualIncome: gti,
        salaried,
        deductions,
        form: formSnapshot()
      },
      outputs: {
        oldTax: oldR.total,
        newTax: newR.total,
        recommended: result.recommended,
        netMonthly: result.netMonthly
      },
      analytics: {
        inputBands: {
          income: window.VMFinance.bandMoney(gti),
          deductions: window.VMFinance.bandMoney(totalDeductions)
        },
        outputBands: {
          oldTax: window.VMFinance.bandMoney(oldR.total),
          newTax: window.VMFinance.bandMoney(newR.total)
        },
        ruleset: rules.id
      }
    };

    resultsDiv.classList.add('show');
    scheduleSection.classList.add('show');
  }

  function renderCompare(oldR, newR, gti, hraExemption, totalDeductions, stdOld, stdNew, salaried) {
    const rows = [
      ['Gross Salary', grossText(), grossText()],
      ['Gross Total Income', gti, gti],
      ['Standard Deduction', formatMoney(stdOld), formatMoney(stdNew)],
      ['HRA Exemption', formatMoney(hraExemption), '—'],
      ['Deductions (80C, 80D…)', formatMoney(totalDeductions), '—'],
      ['Taxable Income', formatMoney(oldR.taxable), formatMoney(newR.taxable)],
      ['Tax on Slabs', formatMoney(oldR.slab), formatMoney(newR.slab)],
      ['Rebate u/s 87A', '-' + formatMoney(oldR.rebate), '-' + formatMoney(newR.rebate)],
      ['Surcharge', formatMoney(oldR.surcharge), formatMoney(newR.surcharge)],
      ['Health &amp; Edu Cess (4%)', formatMoney(oldR.cess), formatMoney(newR.cess)]
    ];
    let html = rows.map(r =>
      '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>'
    ).join('');
    html +=
      '<tr class="total-row"><td>Total Tax</td><td>' + formatMoney(oldR.total) + '</td><td>' + formatMoney(newR.total) + '</td></tr>' +
      '<tr class="total-row"><td>In-hand / month</td><td>' + formatMoney((gti - oldR.total) / 12) + '</td><td>' + formatMoney((gti - newR.total) / 12) + '</td></tr>';
    cmpBody.innerHTML = html;

    function grossText() {
      return formatMoney(gti - (parseFloat(other.value) || 0));
    }
  }

  function renderChart(oldR, newR) {
    const W = 320, H = 240, padL = 34, padB = 30, padT = 14;
    const baseY = H - padB;
    const maxV = Math.max(oldR.total, newR.total, 1) * 1.12;
    const y = function (v) { return baseY - (baseY - padT) * (v / maxV); };
    const barW = 56;

    let grid = '';
    for (let t = 0; t <= 4; t++) {
      const val = maxV * t / 4;
      const yy = y(val);
      grid += '<line class="chart-grid" x1="' + padL + '" y1="' + yy + '" x2="' + (W - 14) + '" y2="' + yy + '"/>' +
        '<text class="chart-tick" x="' + (padL - 6) + '" y="' + (yy + 3) + '" text-anchor="end">' + compact(val) + '</text>';
    }

    const bars = [{ label: 'Old Regime', cx: 96, d: oldR }, { label: 'New Regime', cx: 224, d: newR }];
    let out = '';
    bars.forEach(function (b) {
      const d = b.d;
      const taxY = y(d.slab);
      const surY = y(d.slab + d.surcharge);
      const cesY = y(d.slab + d.surcharge + d.cess);
      out +=
        '<g class="chart-hit" data-label="' + b.label + '" data-total="' + d.total + '"' +
          ' data-slab="' + d.slab + '" data-surcharge="' + d.surcharge + '" data-cess="' + d.cess + '">' +
          '<circle class="chart-hit-circle" cx="' + b.cx + '" cy="' + (baseY - 75) + '" r="58"/>' +
          '<rect class="bar-slab" x="' + (b.cx - barW / 2) + '" y="' + taxY + '" width="' + barW + '" height="' + Math.max(0, baseY - taxY) + '"/>' +
          '<rect class="bar-sur" x="' + (b.cx - barW / 2) + '" y="' + surY + '" width="' + barW + '" height="' + Math.max(0, taxY - surY) + '"/>' +
          '<rect class="bar-cess" x="' + (b.cx - barW / 2) + '" y="' + cesY + '" width="' + barW + '" height="' + Math.max(0, surY - cesY) + '"/>' +
        '</g>' +
        '<text class="chart-xlabel" x="' + b.cx + '" y="' + (H - 8) + '" text-anchor="middle">' + b.label + '</text>' +
        '<text class="chart-xlabel bar-total" x="' + b.cx + '" y="' + Math.max(10, cesY - 6) + '" text-anchor="middle">' + compact(d.total) + '</text>';
    });
    growthChart.innerHTML = grid + out;
    wireChartHover();
  }

  function wireChartHover() {
    tooltip.style.display = 'none';
    growthChart.querySelectorAll('.chart-hit').forEach(function (g) {
      g.addEventListener('mouseenter', function () {
        tooltip.innerHTML =
          '<strong>' + g.dataset.label + '</strong><br>' +
          '<span class="tt-invested">Slab tax ' + formatMoney(g.dataset.slab) + '</span><br>' +
          '<span class="tt-invested">Surcharge ' + formatMoney(g.dataset.surcharge) + '</span><br>' +
          '<span class="tt-invested">Cess ' + formatMoney(g.dataset.cess) + '</span><br>' +
          '<span class="tt-total">Total ' + formatMoney(g.dataset.total) + '</span>';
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

  function formSnapshot() {
    return {
      employment: empSalaried.checked ? 'salaried' : 'self',
      gross: gross.value,
      basic: basic.value, hra: hra.value, allow: allow.value, lta: lta.value,
      bonus: bonus.value, other: other.value, rent: rent.value, hraExempt: hraExempt.value,
      city: cityMetro.checked ? 'metro' : 'nonmetro',
      d80c: d80c.value, nps: nps.value, health: health.value, homeLoan: homeLoan.value,
      eduLoan: eduLoan.value, donation: donation.value, savingsInt: savingsInt.value, otherDed: otherDed.value
    };
  }

  function saveToStorage() {
    localStorage.setItem('incomeTaxCalc', JSON.stringify(formSnapshot()));
  }

  function showSaved() {
    saveMsg.classList.add('show');
    setTimeout(function () { saveMsg.classList.remove('show'); }, 2000);
  }

  function loadFromStorage() {
    const raw = localStorage.getItem('incomeTaxCalc');
    if (!raw) return false;
    try {
      restoring = true;
      const d = JSON.parse(raw);
      if (d.employment === 'self') empSelf.checked = true; else empSalaried.checked = true;
      if (d.city === 'nonmetro') cityNonmetro.checked = true; else cityMetro.checked = true;
      if (d.gross !== undefined) gross.value = d.gross;
      if (d.basic !== undefined) basic.value = d.basic;
      if (d.hra) hra.value = d.hra;
      if (d.allow) allow.value = d.allow;
      if (d.lta) lta.value = d.lta;
      if (d.bonus) bonus.value = d.bonus;
      if (d.other) other.value = d.other;
      if (d.rent) rent.value = d.rent;
      if (d.hraExempt !== undefined) { hraExempt.value = d.hraExempt; hraExempt.dataset.userSet = '1'; }
      if (d.d80c) d80c.value = d.d80c;
      if (d.nps) nps.value = d.nps;
      if (d.health) health.value = d.health;
      if (d.homeLoan) homeLoan.value = d.homeLoan;
      if (d.eduLoan) eduLoan.value = d.eduLoan;
      if (d.donation) donation.value = d.donation;
      if (d.savingsInt) savingsInt.value = d.savingsInt;
      if (d.otherDed) otherDed.value = d.otherDed;
      syncEmployment();
      restoring = false;
      return true;
    } catch (e) {
      restoring = false;
      return false;
    }
  }

  function recompute() {
    if (resultsDiv.classList.contains('show')) runCalculation();
  }

  hraExempt.addEventListener('input', function () { hraExempt.dataset.userSet = '1'; });
  [basic, hra, rent, cityMetro, cityNonmetro].forEach(function (el) {
    el.addEventListener('change', function () { liveHRA(); });
  });
  gross.addEventListener('change', deriveFromGross);
  empSalaried.addEventListener('change', function () { syncEmployment(); recompute(); });
  empSelf.addEventListener('change', function () { syncEmployment(); recompute(); });
  calculateBtn.addEventListener('click', runCalculation);
  if (window.VMCalcShare) {
    window.VMCalcShare.attachSave({
      buttonId: 'saveBtn',
      statusId: 'planStatus',
      calculate: runCalculation,
      saveLocal: saveToStorage,
      showSaved,
      getRun: () => lastRun,
      savedMessage: 'Saved to your dashboard. Use “Apply to my plan” to update tax inputs.'
    });
    window.VMCalcShare.attachApply({
      buttonId: 'applyToPlan',
      statusId: 'planStatus',
      getRun: () => lastRun
    });
  } else {
    saveBtn.addEventListener('click', function () { saveToStorage(); showSaved(); });
  }

  if (window.VittiCurrency) {
    window.VittiCurrency.onChange(function () {
      currencySymbol = window.VittiCurrency.symbol;
      updateCurrencySuffixes();
      recompute();
    });
  }
  updateCurrencySuffixes();

  if (!loadFromStorage()) {
    liveHRA();
  }

  // Show a result for the pre-filled (or restored) inputs straight away, so
  // the first visit is never an empty card. Invalid inputs simply show their
  // inline error, exactly as a Calculate click would.
  resultsDiv.dataset.vmAuto = '1';
  runCalculation();
  setTimeout(() => { delete resultsDiv.dataset.vmAuto; }, 0);

  document.getElementById('downloadPdf').addEventListener('click', function () {
    const existing = document.querySelector('.print-only');
    if (existing) existing.remove();

    const printContainer = document.getElementById('scheduleSection').cloneNode(true);
    printContainer.classList.add('print-only');

    const formSummary = document.createElement('div');
    formSummary.style.cssText = 'padding:0 0 16px 0;font-family:sans-serif;font-size:13px;color:#333';
    formSummary.innerHTML =
      '<div style="display:flex;gap:24px;flex-wrap:wrap">' +
        '<div><strong>Employment:</strong> ' + (empSalaried.checked ? 'Salaried' : 'Self-employed') + '</div>' +
        '<div><strong>Gross Total Income:</strong> ' + formatMoney((parseFloat(basic.value) || 0) * 12 + (parseFloat(hra.value) || 0) * 12 + (parseFloat(allow.value) || 0) * 12 + (parseFloat(lta.value) || 0) + (parseFloat(bonus.value) || 0) + (parseFloat(other.value) || 0)) + '</div>' +
        '<div><strong>City:</strong> ' + (cityMetro.checked ? 'Metro' : 'Non-metro') + '</div>' +
      '</div>';
    printContainer.prepend(formSummary);

    document.body.appendChild(printContainer);
    setTimeout(function () {
      window.print();
      document.body.removeChild(printContainer);
    }, 100);
  });
