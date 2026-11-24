// Regression tests for the pure holdings math. dashboard-holdings.js only
// starts its UI when #holdingList exists, so it is safe on this page.
(function () {
  'use strict';

  const results = [];
  function check(name, fn) {
    try {
      const detail = fn();
      results.push({ name, ok: true, detail: detail || '' });
    } catch (e) {
      results.push({ name, ok: false, detail: e.message });
    }
  }
  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }

  const M = window.VMHoldingMath;

  check('types match finance allocation tax savers', function () {
    ['epf', 'ppf', 'nps', 'elss'].forEach((key) => {
      ok(M.TYPES.some((t) => t.key === key), key + ' missing from types');
      ok(M.TAX_SAVING.has(key), key + ' not flagged as tax saver');
    });
    ok(M.typeMeta('unknown').label === 'Other', 'unknown type fallback wrong');
    return 'epf · ppf · nps · elss';
  });

  check('number ignores missing, invalid and negative amounts', function () {
    ok(M.number(undefined) === 0 && M.number('abc') === 0, 'invalid not zeroed');
    ok(M.number(-50) === 0, 'negative not zeroed');
    ok(M.number('12000.50') === 12000.5, 'valid amount wrong');
    return '0 / 0 / 0 / 12000.5';
  });

  check('gainFor handles gains, losses and zero cost basis', function () {
    const gain = M.gainFor({ invested: 100000, currentValue: 120000 });
    const loss = M.gainFor({ invested: 50000, currentValue: 45000 });
    const free = M.gainFor({ invested: 0, currentValue: 8000 });
    ok(gain.gain === 20000 && gain.pct === 20, 'gain wrong');
    ok(loss.gain === -5000 && loss.pct === -10, 'loss wrong');
    ok(free.gain === 8000 && free.pct === null, 'zero basis should have null pct');
    return '+20% / −10% / null';
  });

  const holdings = [
    { name: 'Index Fund', type: 'equity', invested: 100000, currentValue: 120000 },
    { name: 'ELSS', type: 'elss', invested: 50000, currentValue: 45000 },
    { name: 'PPF', type: 'ppf', invested: 30000, currentValue: 33000 },
    { name: 'Gold', type: 'gold', invested: 20000, currentValue: 20000 }
  ];

  check('summary totals invested, current value and overall gain', function () {
    const info = M.summary(holdings);
    ok(info.count === 4, 'count wrong');
    ok(info.invested === 200000 && info.currentValue === 218000, 'totals wrong');
    ok(info.gain === 18000 && info.gainPct === 9, 'gain wrong');
    return '₹2,00,000 invested · ₹2,18,000 current · +9%';
  });

  check('summary groups allocation by type and sorts by value', function () {
    const info = M.summary(holdings);
    ok(info.allocation.length === 4, 'allocation length wrong');
    ok(info.allocation[0].type === 'equity' && info.allocation[0].pct === 55, 'top allocation wrong');
    ok(info.allocation[1].type === 'elss' && info.allocation[2].type === 'ppf', 'ordering wrong');
    ok(info.allocation[0].color.indexOf('var(') === 0, 'colour should be a token');
    return 'equity 55% · ELSS 21% · PPF 15% · gold 9%';
  });

  check('summary detects tax-saving instruments', function () {
    const info = M.summary(holdings);
    ok(info.taxSavingCount === 2, 'tax saver count wrong: ' + info.taxSavingCount);
    ok(info.taxSavingValue === 78000, 'tax saver value wrong: ' + info.taxSavingValue);
    ok(info.topHolding.name === 'Index Fund', 'top holding wrong');
    return '2 instruments · ₹78,000';
  });

  check('summary handles an empty portfolio', function () {
    const info = M.summary([]);
    ok(info.count === 0 && info.invested === 0 && info.currentValue === 0, 'empty totals wrong');
    ok(info.gainPct === null && info.allocation.length === 0 && info.topHolding === null, 'empty derived values wrong');
    return '0 holdings · no allocation';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
