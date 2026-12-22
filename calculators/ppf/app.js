const freqMonthly = document.getElementById('freqMonthly');
  const freqYearly = document.getElementById('freqYearly');
  const contributionInput = document.getElementById('contribution');
  const contributionLabel = document.getElementById('contributionLabel');
  const yearsInput = document.getElementById('years');
  const rateInput = document.getElementById('rate');
  const saveBtn = document.getElementById('saveBtn');
  const saveMsg = document.getElementById('saveMsg');
  const calculateBtn = document.getElementById('calculate');
  const errorDiv = document.getElementById('error');
  const resultsDiv = document.getElementById('results');
  const annualDepositEl = document.getElementById('annualDeposit');
  const investedEl = document.getElementById('invested');
  const interestEl = document.getElementById('interest');
  const maturityEl = document.getElementById('maturity');

  let currencySymbol = window.VittiCurrency ? window.VittiCurrency.symbol : '₹';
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

  function updateFreq() {
    contributionLabel.textContent = freqMonthly.checked ? 'Monthly Deposit' : 'Yearly Deposit';
  }

  function convertContribution() {
    const cur = parseFloat(contributionInput.value);
    if (!cur || isNaN(cur)) return;
    contributionInput.value = freqMonthly.checked ? Math.round(cur / 12) : Math.round(cur * 12);
  }

  function computeMaturity(frequency, amount, annual, years, annualRate) {
    let balance = 0;
    if (frequency === 'yearly') {
      for (let y = 0; y < years; y++) {
        balance += annual;
        balance += balance * annualRate / 100;
      }
    } else {
      const monthlyRate = annualRate / 100 / 12;
      for (let y = 0; y < years; y++) {
        const monthlyBalances = [];
        for (let m = 0; m < 12; m++) {
          balance += amount;
          monthlyBalances.push(balance);
        }
        const sumBalances = monthlyBalances.reduce((s, b) => s + b, 0);
        balance += sumBalances * monthlyRate;
      }
    }
    return balance;
  }

  function runCalculation() {
    // A new run starts clean: on a validation error the previous figures must
    // not stay on screen next to the message.
    resultsDiv.classList.remove('show');
    const staleSchedule = document.getElementById('scheduleSection');
    if (staleSchedule) staleSchedule.classList.remove('show');
    errorDiv.textContent = '';
    lastRun = null;
    const frequency = freqMonthly.checked ? 'monthly' : 'yearly';
    const amount = parseFloat(contributionInput.value);
    const years = parseInt(yearsInput.value, 10);
    const rate = parseFloat(rateInput.value);
    const annual = frequency === 'monthly' ? amount * 12 : amount;

    if (!amount || amount <= 0) {
      errorDiv.textContent = 'Please enter a valid deposit amount.';
      return;
    }
    if (annual < 500) {
      errorDiv.textContent = 'The minimum PPF deposit is ₹500 per financial year.';
      return;
    }
    if (annual > 150000) {
      errorDiv.textContent = 'The maximum PPF deposit is ₹1,50,000 per financial year.';
      return;
    }
    if (!years || years < 15) {
      errorDiv.textContent = 'PPF has a minimum tenure of 15 years.';
      return;
    }
    if (years > 50) {
      errorDiv.textContent = 'PPF tenure is capped at 50 years.';
      return;
    }
    if (!window.VMFinance.validRate(rateInput.value)) {
      errorDiv.textContent = 'Please enter a valid interest rate.';
      return;
    }

    const invested = annual * years;
    const maturity = computeMaturity(frequency, amount, annual, years, rate);
    const interest = maturity - invested;

    annualDepositEl.textContent = formatMoney(annual);
    investedEl.textContent = formatMoney(invested);
    interestEl.textContent = formatMoney(interest);
    maturityEl.textContent = formatMoney(maturity);
    resultsDiv.classList.add('show');

    lastRun = {
      tool: 'ppf',
      inputs: {
        frequency,
        annualDeposit: annual,
        contribution: amount,
        years,
        annualRate: rate
      },
      outputs: {
        invested,
        maturity,
        interest
      }
    };
  }

  function saveToStorage() {
    const data = {
      freq: freqMonthly.checked ? 'monthly' : 'yearly',
      contribution: contributionInput.value,
      years: yearsInput.value,
      rate: rateInput.value
    };
    localStorage.setItem('ppfCalc', JSON.stringify(data));
  }

  function showSaved() {
    saveMsg.classList.add('show');
    setTimeout(() => saveMsg.classList.remove('show'), 2000);
  }

  function updateCurrencySuffix() {
    contributionInput.closest('.input-suffix').dataset.suffix = currencySymbol;
  }

  if (window.VittiCurrency) {
    window.VittiCurrency.onChange(function () {
      currencySymbol = window.VittiCurrency.symbol;
      updateCurrencySuffix();
      recompute();
    });
  }
  updateCurrencySuffix();

  function loadFromStorage() {
    const raw = localStorage.getItem('ppfCalc');
    if (!raw) return false;
    try {
      const d = JSON.parse(raw);
      if (d.contribution) contributionInput.value = d.contribution;
      if (d.years) yearsInput.value = d.years;
      if (d.rate) rateInput.value = d.rate;
      if (d.freq === 'yearly') freqYearly.checked = true;
      else freqMonthly.checked = true;
      updateFreq();
      return true;
    } catch (e) {
      return false;
    }
  }

  function recompute() {
    if (resultsDiv.classList.contains('show')) runCalculation();
  }

  freqMonthly.addEventListener('change', () => { convertContribution(); updateFreq(); recompute(); });
  freqYearly.addEventListener('change', () => { convertContribution(); updateFreq(); recompute(); });
  calculateBtn.addEventListener('click', runCalculation);
  if (window.VMCalcShare) {
    window.VMCalcShare.attachSave({
      buttonId: 'saveBtn',
      statusId: 'planStatus',
      calculate: runCalculation,
      saveLocal: saveToStorage,
      showSaved,
      getRun: () => lastRun,
      savedMessage: 'Saved to your dashboard.'
    });
  } else {
    saveBtn.addEventListener('click', () => { saveToStorage(); showSaved(); });
  }

  if (!loadFromStorage()) updateFreq();

  // Show a result for the pre-filled (or restored) inputs straight away, so
  // the first visit is never an empty card. Invalid inputs simply show their
  // inline error, exactly as a Calculate click would.
  resultsDiv.dataset.vmAuto = '1';
  runCalculation();
  setTimeout(() => { delete resultsDiv.dataset.vmAuto; }, 0);
