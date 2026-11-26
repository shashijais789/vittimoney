const PRESETS = {
  personal:  { rate: 11,    maxYears: 5,  amountPh: '5,00,000' },
  car:       { rate: 9,     maxYears: 7,  amountPh: '8,00,000' },
  education: { rate: 8.8,   maxYears: 15, amountPh: '10,00,000' },
  twowheeler:{ rate: 11.5,  maxYears: 4,  amountPh: '1,00,000' },
  gold:      { rate: 8.5,   maxYears: 3,  amountPh: '1,00,000' },
  other:     { rate: 10,    maxYears: 10, amountPh: '1,00,000' }
};

const amountInput = document.getElementById('amount');
const rateInput = document.getElementById('rate');
const yearsInput = document.getElementById('years');
const monthsInput = document.getElementById('months');
const typeSelect = document.getElementById('loantype');
const startDateInput = document.getElementById('startDate');
const calculateBtn = document.getElementById('calculate');
const resultsDiv = document.getElementById('results');
const errorDiv = document.getElementById('error');
const monthlyEl = document.getElementById('monthly');
const totalEl = document.getElementById('total');
const interestEl = document.getElementById('interest');
const lastDateEl = document.getElementById('lastDate');
const scheduleSection = document.getElementById('scheduleSection');
const scheduleBody = document.getElementById('scheduleBody');
const scheduleCount = document.getElementById('scheduleCount');
const saveBtn = document.getElementById('saveBtn');
const saveMsg = document.getElementById('saveMsg');

let currencySymbol = window.VittiCurrency ? window.VittiCurrency.symbol : '\u20B9';
let lastRun = null;

function syncCurrencySuffix() {
  document.querySelectorAll('.input-suffix[data-suffix]').forEach(el => {
    if (['$', 'R$', '\u00A5', '\u00A3', '\u20AC', '\u20B9'].includes(el.dataset.suffix)) {
      el.dataset.suffix = currencySymbol;
    }
  });
}

if (window.VittiCurrency) {
  window.VittiCurrency.onChange(function () {
    currencySymbol = window.VittiCurrency.symbol;
    syncCurrencySuffix();
    if (scheduleSection.classList.contains('show')) runCalculation();
  });
}
syncCurrencySuffix();

function showSaved() {
  saveMsg.classList.add('show');
  setTimeout(() => saveMsg.classList.remove('show'), 2000);
}

function formatMoney(n) {
  if (window.VittiCurrency) return window.VittiCurrency.format(n);
  if (n == null || isNaN(n)) n = 0;
  const [intPart, decPart] = n.toFixed(2).split('.');
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  if (rest) {
    return currencySymbol + rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 + '.' + decPart;
  }
  return currencySymbol + last3 + '.' + decPart;
}

function formatDate(date) {
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return date.getDate() + ' ' + months[date.getMonth()] + ' ' + date.getFullYear();
}

function addMonths(date, n) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + n);
  return d;
}

function totalMonths() {
  return (parseFloat(yearsInput.value) || 0) * 12 + (parseFloat(monthsInput.value) || 0);
}

function calculateEMI(principal, annualRate, n) {
  const monthlyRate = annualRate / 100 / 12;
  if (monthlyRate === 0) return principal / n;
  return principal * monthlyRate * Math.pow(1 + monthlyRate, n) / (Math.pow(1 + monthlyRate, n) - 1);
}

function applyPreset() {
  const p = PRESETS[typeSelect.value] || PRESETS.other;
  rateInput.value = p.rate;
  amountInput.placeholder = p.amountPh;
  yearsInput.max = p.maxYears;
  const y = parseFloat(yearsInput.value) || 0;
  if (y > p.maxYears) yearsInput.value = p.maxYears;
}

typeSelect.addEventListener('change', applyPreset);

function saveToStorage() {
  const data = {
    type: typeSelect.value,
    amount: amountInput.value,
    rate: rateInput.value,
    years: yearsInput.value,
    months: monthsInput.value,
    startDate: startDateInput.value
  };
  localStorage.setItem('otherLoanCalc', JSON.stringify(data));
}

function runCalculation() {
  errorDiv.textContent = '';
  lastRun = null;
  const principal = parseFloat(amountInput.value);
  const annualRate = parseFloat(rateInput.value);
  const n = totalMonths();
  const startDateVal = startDateInput.value;

  if (!principal || principal <= 0) {
    errorDiv.textContent = 'Please enter a valid loan amount.';
    return;
  }
  if (!window.VMFinance.validRate(rateInput.value)) {
    errorDiv.textContent = 'Please enter a valid interest rate.';
    return;
  }
  if (!n || n <= 0) {
    errorDiv.textContent = 'Please enter a valid tenure.';
    return;
  }
  if (!startDateVal) {
    errorDiv.textContent = 'Please select a start date.';
    return;
  }

  const startDate = new Date(startDateVal + 'T00:00:00');
  const emi = calculateEMI(principal, annualRate, n);
  const totalPaid = emi * n;
  const totalInterest = totalPaid - principal;

  monthlyEl.textContent = formatMoney(emi);
  totalEl.textContent = formatMoney(totalPaid);
  interestEl.textContent = formatMoney(totalInterest);
  lastDateEl.textContent = formatDate(addMonths(startDate, n - 1));
  resultsDiv.classList.add('show');

  const rows = [];
  let balance = principal;
  const monthlyRate = annualRate / 100 / 12;
  for (let i = 1; i <= n; i++) {
    const interest = balance * monthlyRate;
    let principalPart = emi - interest;
    if (principalPart > balance) principalPart = balance;
    if (principalPart < 0) principalPart = 0;
    balance -= principalPart;
    if (balance < 0) balance = 0;
    rows.push({ emi, principal: principalPart, interest });
  }
  rows[rows.length - 1].emi = rows[rows.length - 1].principal + rows[rows.length - 1].interest;

  scheduleBody.innerHTML = rows.map((r, idx) => `
    <tr class="${idx === rows.length - 1 ? 'paid' : ''}">
      <td>${idx + 1}</td>
      <td>${formatDate(addMonths(startDate, idx))}</td>
      <td>${formatMoney(r.emi)}</td>
      <td>${formatMoney(r.principal)}</td>
      <td>${formatMoney(r.interest)}</td>
      <td>${idx === rows.length - 1 ? '0' : formatMoney(principal - rows.slice(0, idx + 1).reduce((s, x) => s + x.principal, 0))}</td>
    </tr>`).join('');

  scheduleCount.textContent = n + ' months';
  document.getElementById('sumPrincipal').textContent = formatMoney(principal);
  document.getElementById('sumTotalPayment').textContent = formatMoney(totalPaid);
  document.getElementById('sumTotalInterest').textContent = formatMoney(totalInterest);
  document.getElementById('sumRatio').textContent = (totalInterest / principal * 100).toFixed(1) + '%';
  document.getElementById('sumEmi').textContent = formatMoney(emi);
  document.getElementById('sumFirstDate').textContent = formatDate(startDate);
  document.getElementById('sumLastDate').textContent = formatDate(addMonths(startDate, n - 1));
  document.getElementById('sumEmis').textContent = n;
  scheduleSection.classList.add('show');

  lastRun = {
    tool: 'other-loan',
    inputs: {
      loanType: typeSelect.value,
      principal,
      annualRate,
      months: n,
      startDate: startDateVal
    },
    outputs: {
      monthlyEmi: emi,
      totalInterest,
      totalPayment: totalPaid,
      payoffDate: document.getElementById('lastDate').textContent
    }
  };
}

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
  saveBtn.addEventListener('click', () => {
    saveToStorage();
    showSaved();
  });
}

function loadFromStorage() {
  const raw = localStorage.getItem('otherLoanCalc');
  if (!raw) return false;
  try {
    const d = JSON.parse(raw);
    if (d.type) typeSelect.value = d.type;
    applyPreset();
    if (d.amount) amountInput.value = d.amount;
    if (d.rate) rateInput.value = d.rate;
    if (d.years) yearsInput.value = d.years;
    if (d.months !== undefined) monthsInput.value = d.months;
    if (d.startDate) startDateInput.value = d.startDate;
    return true;
  } catch (e) {
    return false;
  }
}

if (!loadFromStorage()) {
  startDateInput.value = new Date().toISOString().slice(0, 10);
}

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
      <div><strong>Loan Type:</strong> ${typeSelect.options[typeSelect.selectedIndex].text}</div>
      <div><strong>Loan Amount:</strong> ${formatMoney(parseFloat(amountInput.value))}</div>
      <div><strong>Rate:</strong> ${rateInput.value}%</div>
      <div><strong>Term:</strong> ${yearsInput.value} yrs ${monthsInput.value} mths</div>
      <div><strong>First EMI Date:</strong> ${formatDate(new Date(startDateInput.value + 'T00:00:00'))}</div>
      <div><strong>EMI:</strong> ${monthlyEl.textContent}</div>
    </div>`;
  printContainer.prepend(formSummary);

  document.body.appendChild(printContainer);

  setTimeout(() => {
    window.print();
    document.body.removeChild(printContainer);
    wrap.style.maxHeight = '';
    wrap.style.overflow = '';
  }, 100);
});
