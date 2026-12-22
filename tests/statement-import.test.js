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
  function eq(actual, expected) {
    if (actual !== expected) throw new Error('Expected ' + expected + ', got ' + actual);
    return actual + ' === ' + expected;
  }

  const P = window.VMStatementParsers;
  const BANK = [
    'ACCOUNT STATEMENT · HDFC Bank · Account XXXX1234 · Period 2026-11',
    'Date,Description,Debit,Credit,Balance',
    '2026-11-01,Opening balance,,,100000',
    '2026-11-02,Coffee shop,250,,99750',
    '2026-11-03,Salary credit,,50000,149750'
  ].join('\n');
  const LOAN = [
    'Date,Principal,Interest,Outstanding,Rate,Months Remaining,EMI',
    '2026-10-01,12500,21500,2967500,8.5,240,34000'
  ].join('\n');
  const PPF = [
    'Financial Year,Opening Balance,Contribution,Interest,Closing Balance',
    '2025-26,147000,50000,8000,205000'
  ].join('\n');
  const EPF = [
    'Financial Year,Employee Share,Employer Share,Interest,Closing Balance',
    '2025-26,120000,90000,15000,225000'
  ].join('\n');

  await check('module is exposed with all helpers', function () {
    ok(P, 'VMStatementParsers missing');
    ['parseCsv', 'detectType', 'normalise', 'validateBatch', 'redact', 'fingerprint', 'sha256', 'buildRollbackPlan']
      .forEach((key) => ok(typeof P[key] === 'function', key + ' missing'));
    return 'loaded';
  });

  await check('standard bank CSV parses rows, redaction and balance continuity', function () {
    const detection = P.detectType('hdfc-bank-statement.csv', BANK);
    ok(detection.ok, 'detection failed: ' + detection.reason);
    eq(detection.type, 'bank-csv');
    const raw = P.parseBankCsv(BANK, { headerIndex: detection.headerIndex, filenameHint: true });
    ok(raw.ok, 'parse failed: ' + raw.error);
    eq(raw.rows.length, 2); // opening-balance carry-forward is not a transaction
    eq(raw.rows[1].date, '2026-11-03');
    eq(raw.rows[1].type, 'income');
    eq(raw.rows[1].amount, 50000);
    eq(raw.rows[1].category, 'salary');
    ok(raw.continuity > 0.99, 'balance continuity was ' + raw.continuity);
    const normalised = P.validateBatch(BANK, P.normalise('bank-csv', raw, BANK, { fileHash: 'abc' }));
    ok(normalised.ok, 'validation failed');
    ok(normalised.confidence >= 85, 'confidence was ' + normalised.confidence);
    eq(normalised.fileHash, 'abc');
    return '2 rows, confidence ' + normalised.confidence;
  });

  await check('unknown layout is rejected with named signatures', function () {
    const detection = P.detectType('random.csv', 'foo,bar,baz\n1,2,3\n');
    ok(!detection.ok, 'unknown layout was accepted');
    ok(/Unrecognized statement layout/.test(detection.reason), 'unexpected reason: ' + detection.reason);
    ok(/Financial Year/.test(detection.reason), 'reason does not name signatures');
    return detection.reason.slice(0, 60) + '…';
  });

  await check('ambiguous dates are rejected without a locale', function () {
    const text = 'Date,Description,Debit,Credit,Balance\n03/04/2026,Coffee,250,,99750\n';
    ok(P.findAmbiguousDates(text).includes('03/04/2026'), 'ambiguous date not found');
    const raw = P.parseBankCsv(text, {});
    const checked = P.validateBatch(text, P.normalise('bank-csv', raw, text));
    ok(!checked.ok, 'ambiguous date was accepted');
    ok(/Ambiguous date/.test(checked.error), 'unexpected error: ' + checked.error);
    return checked.error;
  });

  await check('declared locale resolves ambiguous slash dates', function () {
    const text = 'Date,Description,Debit,Credit,Balance\n03/04/2026,Coffee,250,,4750\n';
    ok(P.findAmbiguousDates(text).includes('03/04/2026'), 'date was not flagged in automatic mode');
    eq(P.findAmbiguousDates(text, { locale: 'DMY' }).length, 0);
    const dmy = P.parseBankCsv(text, { locale: 'DMY' });
    ok(dmy.ok, 'DMY parse failed: ' + dmy.error);
    eq(dmy.rows[0].date, '2026-04-03');
    const us = P.parseBankCsv(text, { locale: 'US' });
    ok(us.ok, 'US parse failed: ' + us.error);
    eq(us.rows[0].date, '2026-03-04');
    const checked = P.validateBatch(text, P.normalise('bank-csv', dmy, text), { locale: 'DMY' });
    ok(checked.ok, 'DMY validation failed: ' + checked.error);
    return '03/04/2026 → 2026-04-03 (DMY) / 2026-03-04 (US)';
  });

  await check('redaction strips account, PAN, Aadhaar, UPI and email tokens', function () {
    const raw = 'Pay AABCU9603R to rahul@okhdfcbank, email rahul@example.com, AADHAAR 1234 5678 9012, acc 987654321012, ref 123456789';
    const clean = P.redact(raw);
    ['AABCU9603R', 'rahul@okhdfcbank', 'rahul@example.com', '1234 5678 9012', '987654321012', '123456789']
      .forEach((token) => ok(!clean.includes(token), token + ' survived redaction: ' + clean));
    ok(P.isRedacted(clean), 'isRedacted returned false: ' + clean);
    return clean;
  });

  await check('fingerprint is stable for account/date/amount/reference', function () {
    const txn = { accountId: 'acc-1', date: '2026-11-02', amount: 250.5, reference: 'REF123' };
    eq(P.fingerprint(txn), P.fingerprint(Object.assign({}, txn)));
    ok(P.fingerprint(Object.assign({}, txn, { amount: 251.5 })) !== P.fingerprint(txn), 'amount change not detected');
    return P.fingerprint(txn);
  });

  await check('loan/PPF/EPF summaries map to dashboard record shapes', function () {
    const loanRaw = P.parseHomeLoanCsv(LOAN, { filenameHint: true });
    ok(loanRaw.ok, 'loan parse failed: ' + loanRaw.error);
    eq(loanRaw.summary.monthsRemaining, 240);
    eq(loanRaw.summary.annualRate, 8.5);
    eq(loanRaw.summary.outstanding, 2967500);
    const loan = P.normalise('home-loan-csv', loanRaw, LOAN);
    ok(loan.sourceKind === 'bank-csv', 'loan sourceKind wrong');

    const ppfRaw = P.parsePpfCsv(PPF, { filenameHint: true });
    const ppf = P.normalise('ppf-csv', ppfRaw, PPF);
    eq(ppf.summary.invested, 197000);
    eq(ppf.sourceKind, 'ppf');
    const epfRaw = P.parseEpfCsv(EPF, { filenameHint: true });
    const epf = P.normalise('epf-csv', epfRaw, EPF);
    eq(epf.summary.invested, 210000);
    eq(epf.sourceKind, 'epf');
    return 'loan months/rate, PPF ₹1,97,000, EPF ₹2,10,000';
  });

  await check('parseMoney accepts CR/DR suffixes after separators', function () {
    eq(P.parseMoney('1,234.56 CR'), 1234.56);
    eq(P.parseMoney('250 DR'), -250);
    eq(P.parseMoney('₹2,000.00 DR'), -2000);
    eq(P.parseMoney('DR 250'), -250);
    eq(P.parseMoney('(1,234.56)'), -1234.56);
    return 'CR/DR suffixes parsed before separator stripping';
  });

  await check('bank CSV keeps CR/DR suffix rows with the right sign', function () {
    const text = [
      'Date,Description,Amount,Balance',
      '2026-11-01,Opening balance,,100000',
      '2026-11-02,Refund credit,"1,234.56 CR",101234.56',
      '2026-11-03,Coffee shop,250 DR,100984.56'
    ].join('\n');
    const detection = P.detectType('suffix.csv', text);
    ok(detection.ok, 'detection failed: ' + detection.reason);
    const raw = P.parseBankCsv(text, { headerIndex: detection.headerIndex, filenameHint: true });
    ok(raw.ok, 'parse failed: ' + raw.error);
    eq(raw.rows.length, 2);
    eq(raw.rows[0].type, 'income');
    eq(raw.rows[0].amount, 1234.56);
    eq(raw.rows[1].type, 'expense');
    eq(raw.rows[1].amount, 250);
    return '₹1,234.56 CR income, ₹250 DR expense';
  });

  await check('zero amount cell defers to non-zero debit or credit columns', function () {
    const text = [
      'Date,Description,Amount,Debit,Credit,Balance',
      '2026-11-01,Opening balance,,,,100000',
      '2026-11-02,UPI payment,0.00,250,,99750',
      '2026-11-03,Salary credit,0.00,,50000,149750',
      '2026-11-04,Zero row,0.00,,,149750'
    ].join('\n');
    const detection = P.detectType('zero-amount.csv', text);
    ok(detection.ok, 'detection failed: ' + detection.reason);
    const raw = P.parseBankCsv(text, { headerIndex: detection.headerIndex, filenameHint: true });
    ok(raw.ok, 'parse failed: ' + raw.error);
    eq(raw.rows.length, 3);
    eq(raw.rows[0].type, 'expense');
    eq(raw.rows[0].amount, 250);
    eq(raw.rows[1].type, 'income');
    eq(raw.rows[1].amount, 50000);
    eq(raw.rows[2].amount, 0); // no debit/credit value, keep the parsed zero
    return '0.00 placeholders no longer mask ₹250 debit / ₹50,000 credit';
  });

  await check('PPF/EPF FY maps to a valid YYYY-MM periodMonth', function () {
    const ppfRaw = P.parsePpfCsv(PPF, { filenameHint: true });
    const epfRaw = P.parseEpfCsv(EPF, { filenameHint: true });
    const month = /^\d{4}-(0[1-9]|1[0-2])$/;
    ok(month.test(ppfRaw.summary.periodMonth), 'PPF periodMonth invalid: ' + ppfRaw.summary.periodMonth);
    ok(month.test(epfRaw.summary.periodMonth), 'EPF periodMonth invalid: ' + epfRaw.summary.periodMonth);
    eq(ppfRaw.summary.periodMonth, '2026-03');
    eq(epfRaw.summary.periodMonth, '2026-03');
    const unknown = P.parsePpfCsv([
      'Financial Year,Opening Balance,Contribution,Interest,Closing Balance',
      '2026-25,1,2,3,10'
    ].join('\n'), {});
    eq(unknown.summary.periodMonth, '');
    return 'FY 2025-26 → 2026-03; invalid FY omitted';
  });

  await check('invalid rows are counted as skipped while valid rows survive', function () {
    const text = [
      'Date,Description,Debit,Credit,Balance',
      '2026-11-01,Opening balance,,,100000',
      '2026-11-02,Coffee shop,250,,99750',
      '2026-11-03,Bad amount,abc,,99750',
      '2026-11-04,Salary credit,,50000,149750'
    ].join('\n');
    const raw = P.parseBankCsv(text, { filenameHint: true });
    ok(raw.ok, 'parse failed: ' + raw.error);
    eq(raw.rows.length, 2);
    eq(raw.parseErrors, 1);
    const normalised = P.normalise('bank-csv', raw, text);
    eq(normalised.parseErrors, 1);
    return '2 valid rows, 1 skipped';
  });

  await check('rollback plan captures written ids and balances before', function () {
    const targets = [
      { store: 'transactions', record: { id: 'tx-1' } },
      { store: 'accounts', action: 'update', id: 'acc-1', balance: 0 },
      { store: 'holdings', record: { id: 'h-1' } }
    ];
    const plan = P.buildRollbackPlan(targets, [{ id: 'acc-1', balance: 100000 }]);
    eq(plan.balanceBefore.length, 1);
    eq(plan.balanceBefore[0].balance, 100000);
    eq(plan.writtenIds.transactions[0], 'tx-1');
    eq(plan.writtenIds.holdings[0], 'h-1');
    return '1 balance snapshot, 3 written ids';
  });

  await check('analytics import_event rejects file names and raw fields', function () {
    const event = window.Analytics._sanitize('import_event', {
      periodMonth: '2026-11',
      sourceKind: 'bank-csv',
      rowCountBand: '2-10',
      parseStatus: 'parsed',
      fileName: 'bank.csv'
    });
    ok(event === null, 'fileName should make the event null');
    const clean = window.Analytics._sanitize('import_event', {
      periodMonth: '2026-11', sourceKind: 'bank-csv', rowCountBand: '2-10', parseStatus: 'parsed'
    });
    ok(clean && clean.sourceKind === 'bank-csv', 'clean import_event was rejected');
    return 'forbidden fields rejected, metadata allowed';
  });

  await check('file hash is a stable SHA-256 digest', async function () {
    const a = await P.sha256(BANK);
    const b = await P.sha256(BANK);
    eq(a.length, 64);
    eq(a, b);
    ok(a !== await P.sha256(BANK + 'x'), 'different content produced the same hash');
    return a.slice(0, 16) + '…';
  });

  // ---- Real-world Indian layouts (v107) ----------------------------------
  const HDFC_STYLE = [
    'HDFC BANK Ltd.,,,,,,',
    'Statement of account,,,,,,',
    'Account No :XXXXXXXX1234,,,,,,',
    'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
    '********,********,********,********,********,********,********',
    '02/11/26,UPI-SWIGGY-SWIGGY@ICICI-ICIC0DC0099-6345,0000634512345678,02/11/26,250.00,,"99,750.00"',
    '15/11/26,NEFT CR-ACME CORP SALARY NOV,N319262345678,15/11/26,,"50,000.00","1,49,750.00"',
    '20/11/26,ATM WDL-MG ROAD,000000123456,20/11/26,"5,000.00",,"1,44,750.00"'
  ].join('\n');

  await check('HDFC-style export: dd/mm/yy dates, Amt. headers, separator row', function () {
    const d = P.detectType('Acct_Statement.csv', HDFC_STYLE);
    ok(d.ok, 'not detected: ' + d.reason); eq(d.type, 'bank-csv');
    eq(P.findAmbiguousDates(HDFC_STYLE, { locale: 'auto' }).length, 0);
    const r = P.parseBankCsv(HDFC_STYLE, { headerIndex: d.headerIndex, locale: 'auto' });
    ok(r.ok, r.error); eq(r.rows.length, 3); eq(r.parseErrors, 0);
    eq(r.rows[0].date, '2026-11-02'); eq(r.rows[0].type, 'expense'); eq(r.rows[0].amount, 250);
    eq(r.rows[1].type, 'income'); eq(r.rows[1].amount, 50000); eq(r.rows[1].category, 'salary');
    eq(r.rows[2].balance, 144750);
    eq(r.continuity, 1);
    ok(r.rows.every((row) => P.isRedacted(row.note) && P.isRedacted(row.reference)), 'unredacted');
    return r.confidence + '';
  });

  await check('a file whose dates are all ambiguous still asks for the order', function () {
    const text = 'Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\n02/11/26,A,10,,90\n03/11/26,B,10,,80';
    ok(P.findAmbiguousDates(text, { locale: 'auto' }).length > 0, 'should be ambiguous');
    const mixed = 'Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\n13/11/26,A,10,,90\n11/14/26,B,10,,80\n03/04/26,C,10,,70';
    ok(P.findAmbiguousDates(mixed, { locale: 'auto' }).length > 0, 'contradictory file must stay ambiguous');
    return 'asks';
  });

  await check('SBI-style tab export with "2 Nov 2026" dates', function () {
    const text = [
      'Account Name\t:\tMr X',
      'Txn Date\tValue Date\tDescription\tRef No./Cheque No.\tDebit\tCredit\tBalance',
      '2 Nov 2026\t2 Nov 2026\tTO TRANSFER-UPI/DR/634512345678/ZOMATO\tTRANSFER TO 4897\t300.00\t\t9,700.00',
      '5 Nov 2026\t5 Nov 2026\tBY TRANSFER-NEFT*REFUND\tTRANSFER FROM 1234\t\t100.00\t9,800.00'
    ].join('\n');
    const d = P.detectType('sbi.xls.csv', text);
    ok(d.ok, d.reason); eq(d.type, 'bank-csv');
    const r = P.parseBankCsv(text, { headerIndex: d.headerIndex });
    ok(r.ok, r.error); eq(r.rows.length, 2);
    eq(r.rows[0].date, '2026-11-02'); eq(r.rows[0].category, 'food');
    eq(r.rows[1].date, '2026-11-05'); eq(r.rows[1].type, 'income');
    return 'tab';
  });

  await check('dates: month names, dots, two-digit years and trailing times', function () {
    eq(P.toIsoDate('02-Nov-2026'), '2026-11-02');
    eq(P.toIsoDate('2 Nov 26'), '2026-11-02');
    eq(P.toIsoDate('Nov 2, 2026'), '2026-11-02');
    eq(P.toIsoDate('02.11.2026', { locale: 'DMY' }), '2026-11-02');
    eq(P.toIsoDate('15/11/26'), '2026-11-15');
    eq(P.toIsoDate('15/11/2026 10:22:01'), '2026-11-15');
    eq(P.toIsoDate('2026-11-15 10:22'), '2026-11-15');
    eq(P.toIsoDate('31-Feb-2026'), null);
    eq(P.toIsoDate('02/11/26'), null);
    eq(P.toIsoDate('02/11/26', { locale: 'DMY' }), '2026-11-02');
    return 'formats';
  });

  await check('no balance column: accepted for review, with a Dr/Cr column', function () {
    const text = [
      'Transaction Date,Transaction Remarks,Amount (INR),Dr/Cr',
      '13-11-2026,UPI/AMAZON PAY/634512345678,"1,299.00",DR',
      '14-11-2026,IMPS/RAHUL/634512345679,"2,000.00",CR'
    ].join('\n');
    const d = P.detectType('export.csv', text);
    ok(d.ok, d.reason); eq(d.type, 'bank-csv');
    const r = P.parseBankCsv(text, { headerIndex: d.headerIndex });
    ok(r.ok, r.error); eq(r.rows.length, 2);
    eq(r.rows[0].type, 'expense'); eq(r.rows[0].amount, 1299); eq(r.rows[0].category, 'shopping');
    eq(r.rows[1].type, 'income'); eq(r.rows[1].amount, 2000);
    const n = P.validateBatch(text, P.normalise('bank-csv', r, text, {}), {});
    ok(n.ok, n.error);
    ok(n.warnings.some((w) => /Review required/.test(w)), 'should ask for review');
    return 'confidence ' + r.confidence;
  });

  await check('ICICI-style "(INR )" headers with serial and cheque columns', function () {
    const text = [
      'S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )',
      '1,13/11/2026,13/11/2026,-,UPI/NETFLIX/634512345678,649.00,0.00,"9,351.00"',
      '2,14/11/2026,14/11/2026,-,BIL/ELECTRICITY BESCOM,"1,200.00",0.00,"8,151.00"'
    ].join('\n');
    const d = P.detectType('icici.csv', text);
    ok(d.ok, d.reason);
    const r = P.parseBankCsv(text, { headerIndex: d.headerIndex });
    ok(r.ok, r.error); eq(r.rows.length, 2);
    eq(r.rows[0].amount, 649); eq(r.rows[0].type, 'expense'); eq(r.rows[0].category, 'entertainment');
    eq(r.rows[1].category, 'bills'); eq(r.continuity, 1);
    return 'icici';
  });

  await check('column mapping reads a layout detection does not know', function () {
    const text = [
      'My export,,,',
      'When,What,Money out,Money in',
      '13/11/2026,Swiggy order 634512345678,349,',
      '14/11/2026,Refund from Myntra,,999',
      '15/11/2026,Bad row,abc,'
    ].join('\n');
    ok(!P.detectType('x.csv', text).ok, 'should not be auto-detected');
    const m = P.suggestMapping(text);
    eq(m.headerIndex, 1);
    eq(P.parseBankCsv(text, { headerIndex: 1, columns: { date: 0, desc: -1, debit: 2 } }).ok, false);
    const r = P.parseBankCsv(text, { headerIndex: 1, columns: { date: 0, desc: 1, debit: 2, credit: 3, amount: -1, direction: -1, balance: -1 } });
    ok(r.ok, r.error); eq(r.rows.length, 2); eq(r.parseErrors, 1);
    eq(r.rows[0].type, 'expense'); eq(r.rows[0].amount, 349); eq(r.rows[0].category, 'food');
    ok(P.isRedacted(r.rows[0].note), 'note not redacted');
    eq(r.rows[1].type, 'income');
    ok(r.confidence < 85, 'mapped layouts always need review');
    const n = P.validateBatch(text, P.normalise('bank-csv', r, text, {}), {});
    ok(n.ok, n.error); ok(n.warnings.some((w) => /Review required/.test(w)), 'no review warning');
    return 'confidence ' + r.confidence;
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
