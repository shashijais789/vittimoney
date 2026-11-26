(async function () {
  const results = [];
  async function check(name, fn) {
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail: detail || '' });
    } catch (e) {
      results.push({ name, ok: false, detail: e.message });
    }
  }
  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }

  await Analytics.init();
  await Analytics.clear();

  await check('default consent is off', async function () {
    const c = await Analytics.getConsent();
    return ok(c.enabled === false && c.remote.enabled === false, 'consent should be off');
  });

  await check('capture writes nothing while consent is off', async function () {
    const event = await Analytics.capture('finance_snapshot', { ageBand: '25-34' });
    const events = await Analytics.listEvents();
    return ok(event === null && events.length === 0, 'expected no event');
  });

  await check('valid event is stored with month only', async function () {
    await Analytics.setLocalConsent(true);
    const event = await Analytics.capture('finance_snapshot', {
      ageBand: '25-34',
      incomeBand: '₹50k-₹1L / month',
      taxRegime: 'new',
      savingsRateBand: '20-30%'
    });
    ok(event && event.type === 'finance_snapshot', 'event missing');
    ok(/^\d{4}-\d{2}$/.test(event.periodMonth), 'bad periodMonth');
    ok(!('profileId' in event), 'profileId leaked');
    return 'stored event ' + event.id;
  });

  await check('forbidden fields reject the event', async function () {
    const event = await Analytics.capture('calculator_run', {
      tool: 'sip-goal', name: 'Amit', accountNumber: '1234567890'
    });
    return ok(event === null, 'event with PII should be rejected');
  });

  await check('unknown fields are dropped', async function () {
    const event = await Analytics.capture('import_event', {
      sourceKind: 'bank-csv', rowCountBand: '10-49',
      parseStatus: 'draft', surprise: 'ignored'
    });
    ok(event !== null, 'event should be stored');
    return ok(!('surprise' in event.payload), 'unknown field leaked');
  });

  await check('free text in a band field is rejected', async function () {
    const event = await Analytics.capture('finance_snapshot', {
      incomeBand: 'Amit Shah earns 12 lakhs'
    });
    return ok(event === null, 'free text should be rejected');
  });

  await check('file names are rejected', async function () {
    const event = await Analytics.capture('import_event', {
      sourceKind: 'bank-csv', fileName: 'statement.pdf'
    });
    return ok(event === null, 'file name should be rejected');
  });

  await check('riskProfile band is accepted', async function () {
    const event = await Analytics.capture('finance_snapshot', {
      riskProfile: 'regular', savingsRateBand: '20-30%'
    });
    ok(event !== null, 'riskProfile should be accepted');
    return ok(event && event.payload.riskProfile === 'regular', 'riskProfile missing');
  });

  await check('Cr money bands are accepted', async function () {
    const event = await Analytics.capture('finance_snapshot', {
      fireTargetBand: '₹2.5Cr+'
    });
    return ok(event !== null, 'Cr band should be accepted');
  });

  await check('exact money amounts and unsuffixed ranges are rejected as bands', async function () {
    for (const field of ['incomeBand', 'taxBand', 'fireTargetBand', 'fireGapBand']) {
      for (const value of [
        '₹123456', '123456', '₹2500000', '99999',
        '₹123456-₹789012', '123456-789012', '100-499'
      ]) {
        const event = await Analytics.capture('finance_snapshot', { [field]: value });
        ok(event === null, field + ' accepted exact amount/range ' + value);
      }
    }
    return 'exact amounts and ranges rejected';
  });

  await check('explicit money ranges and plus bands are accepted', async function () {
    const event = await Analytics.capture('finance_snapshot', {
      incomeBand: '₹50k–₹1L',
      taxBand: '₹10k-₹25k',
      fireTargetBand: '₹2.5Cr+',
      fireGapBand: '₹0-₹10k',
      savingsRateBand: '20-30%'
    });
    return ok(event !== null, 'explicit bands should be accepted');
  });

  await check('number-shaped values are rejected inside band maps', async function () {
    const badMaps = [
      ['finance_snapshot', { expenseBands: { housing: '123456' } }],
      ['finance_snapshot', { expenseBands: { housing: '₹123456' } }],
      ['allocation_event', { bucketMixBands: { equity: '40' } }],
      ['calculator_run', { inputBands: { income: '₹2500000' } }],
      ['calculator_run', { outputBands: { growth: '50000' } }],
      ['calculator_run', { inputBands: { income: '₹123456-₹789012' } }],
      ['calculator_run', { inputBands: { horizon: '100-499' } }],
      ['calculator_run', { inputBands: { income: '25-34' } }]
    ];
    for (const [type, raw] of badMaps) {
      const event = await Analytics.capture(type, raw);
      ok(event === null, 'bad band map accepted: ' + JSON.stringify(raw));
    }
    return 'exact values inside band maps rejected';
  });

  await check('legitimate calculator band maps are still accepted', async function () {
    const event = await Analytics.capture('calculator_run', {
      tool: 'sip-goal',
      inputBands: {
        age: '25-34', horizon: '30+', monthlySip: '₹10k-₹25k', expectedReturn: '10-20%'
      },
      outputBands: { corpus: '₹1Cr+', growth: '₹50L-₹1Cr' }
    });
    return ok(event !== null, 'calculator band maps should be accepted');
  });

  await check('withdraw clears events and rotates id', async function () {
    const beforeId = (await Analytics.getConsent()).analyticsId;
    await Analytics.withdraw();
    const after = await Analytics.getConsent();
    const events = await Analytics.listEvents();
    ok(events.length === 0, 'events were not cleared');
    ok(after.enabled === false, 'consent should be off');
    ok(after.analyticsId !== beforeId, 'analytics id was not rotated');
    return 'cleared and rotated';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
