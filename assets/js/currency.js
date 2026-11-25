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

  const select = document.getElementById('globalCurrency');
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
    const digits = opts.digits == null ? info.digits : Number(opts.digits);
    const safe = Number.isFinite(number) ? Math.abs(number) : 0;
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
    if (select) {
      select.value = current;
      const label = 'Calculator currency: ' + meta(current).code +
        '. Dashboard records stay in INR.';
      select.title = label;
      select.setAttribute('aria-label', label);
    }
  }

  apply(current);

  if (select) {
    select.addEventListener('change', function () {
      localStorage.setItem(KEY, select.value);
      apply(select.value);
      window.dispatchEvent(new CustomEvent('vitti-currency-change', { detail: select.value }));
    });
  }

  window.VittiCurrency = {
    get symbol() { return current; },
    get code() { return meta(current).code; },
    format,
    formatINR,
    symbolForCode,
    onChange: function (cb) {
      window.addEventListener('vitti-currency-change', function (e) {
        cb(e.detail);
      });
    }
  };
})();
