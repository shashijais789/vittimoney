(function () {
  const KEY = 'vitti-currency';
  const select = document.getElementById('globalCurrency');
  const current = localStorage.getItem(KEY) || '₹';

  function apply(value) {
    document.documentElement.dataset.currency = value;
    if (select) select.value = value;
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
    get symbol() {
      return localStorage.getItem(KEY) || '₹';
    },
    onChange: function (cb) {
      window.addEventListener('vitti-currency-change', function (e) {
        cb(e.detail);
      });
    }
  };
})();