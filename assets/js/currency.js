// currency.js — display currency for calculators and INR formatter for saved data.
// The selector never converts stored money: dashboard records remain INR. It
// only changes the currency used by anonymous/signed-in calculator inputs and
// outputs, with locale-correct grouping for that currency.

(function () {
  'use strict';

  const KEY = 'vitti-currency';
  const DEFAULT = '₹';
  const CURRENCIES = Object.freeze({
    '₹': { code: 'INR', locale: 'en-IN', digits: 2 },
    '$': { code: 'USD', locale: 'en-US', digits: 2 },
    '£': { code: 'GBP', locale: 'en-GB', digits: 2 },
    '€': { code: 'EUR', locale: 'de-DE', digits: 2 },
    '¥': { code: 'JPY', locale: 'ja-JP', digits: 0 },
    'R$': { code: 'BRL', locale: 'pt-BR', digits: 2 }
  });

  const selects = [];
  const stored = localStorage.getItem(KEY);
  let current = CURRENCIES[stored] ? stored : DEFAULT;

  function meta(symbol) {
    return CURRENCIES[symbol] || CURRENCIES[DEFAULT];
  }

  function format(value, options) {
    const opts = options || {};
    const symbol = opts.symbol || current;
    const info = meta(symbol);
    const number = Number(value);
    const safe = Number.isFinite(number) ? Math.abs(number) : 0;
    // One rule everywhere: whole amounts drop ".00" (₹2,31,000), amounts with
    // paise keep both digits (₹1,736.36). An explicit `digits` still wins.
    let digits = opts.digits == null ? info.digits : Number(opts.digits);
    if (opts.digits == null && digits === 2 && Math.round(safe * 100) % 100 === 0) digits = 0;
    const grouped = new Intl.NumberFormat(info.locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }).format(safe);
    return (number < 0 ? '−' : '') + symbol + grouped;
  }

  function formatINR(value, options) {
    return format(value, Object.assign({}, options || {}, { symbol: DEFAULT }));
  }

  function symbolForCode(code) {
    const found = Object.keys(CURRENCIES).find((symbol) => CURRENCIES[symbol].code === code);
    return found || DEFAULT;
  }

  function apply(value) {
    current = CURRENCIES[value] ? value : DEFAULT;
    document.documentElement.dataset.currency = current;
    selects.forEach((select) => {
      select.value = current;
      const label = 'Calculator currency: ' + meta(current).code +
        '. Dashboard records stay in INR.';
      select.title = label;
      select.setAttribute('aria-label', label);
    });
  }

  // Settings owns the currency control now. Any page can hand us a select and
  // it stays in sync with the stored preference and the other bound selects.
  function bindSelect(element) {
    if (!element || selects.indexOf(element) !== -1) return;
    selects.push(element);
    element.addEventListener('change', function () {
      localStorage.setItem(KEY, element.value);
      apply(element.value);
      window.dispatchEvent(new CustomEvent('vitti-currency-change', { detail: element.value }));
    });
    apply(current);
  }

  apply(current);
  const legacySelect = document.getElementById('globalCurrency');
  if (legacySelect) bindSelect(legacySelect);

  window.VittiCurrency = {
    get symbol() { return current; },
    get code() { return meta(current).code; },
    format,
    formatINR,
    symbolForCode,
    bindSelect,
    onChange: function (cb) {
      window.addEventListener('vitti-currency-change', function (e) {
        cb(e.detail);
      });
    }
  };
})();
