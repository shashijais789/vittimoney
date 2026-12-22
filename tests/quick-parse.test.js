// Pure tests for quick capture parsing. Fixed strings and an injected day
// only: the parser has no clock, storage or network access.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 38;

  function check(name, fn) {
    try {
      results.push({ name, ok: true, detail: fn() || '' });
    } catch (e) {
      results.push({ name, ok: false, detail: e.message });
    }
  }
  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }
  function eq(actual, expected, label) {
    if (actual !== expected) throw new Error((label ? label + ': ' : '') + 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
    return String(actual);
  }

  const Q = window.VMQuickParse;
  const TODAY = '2026-12-22';
  const ACCOUNTS = [
    { id: 'a1', name: 'HDFC Savings 1234', type: 'bank' },
    { id: 'a2', name: 'ICICI Card 5678', type: 'credit' },
    { id: 'a3', name: 'Cash wallet', type: 'cash' }
  ];
  const CTX = { today: TODAY, accounts: ACCOUNTS, lastAccountId: 'a3' };
  function line(text, extra) { return Q.parseLine(text, Object.assign({}, CTX, extra || {})); }
  function sms(text, extra) { return Q.parseSms(text, Object.assign({}, CTX, extra || {})); }

  check('namespace is frozen', function () {
    ok(Object.isFrozen(Q), 'VMQuickParse must be frozen');
    ['parseLine', 'parseSms', 'markDuplicates', 'repeats', 'indexHistory'].forEach(function (k) {
      eq(typeof Q[k], 'function', k);
    });
    return 'frozen';
  });

  check('plain amount and merchant become a food expense on today', function () {
    const r = line('250 swiggy');
    ok(r.ok, 'should parse');
    eq(r.draft.amount, 250); eq(r.draft.type, 'expense'); eq(r.draft.category, 'food');
    eq(r.draft.note, 'swiggy'); eq(r.draft.date, TODAY); eq(r.draft.accountId, 'a3');
    return 'food · 250';
  });

  check('leading plus and income words make income', function () {
    eq(line('+85000 salary').draft.type, 'income');
    eq(line('+85000 salary').draft.category, 'salary');
    eq(line('1200 refund amazon').draft.type, 'income');
    eq(line('-300 tea').draft.type, 'expense');
    return 'income detection';
  });

  check('k, lakh and crore suffixes and Indian grouping', function () {
    eq(line('1.2k petrol').draft.amount, 1200);
    eq(line('2L car downpayment').draft.amount, 200000);
    eq(line('2 lakh bonus').draft.amount, 200000);
    eq(line('1,25,000 rent').draft.amount, 125000);
    eq(line('0.5cr flat').draft.amount, 5000000);
    return 'suffixes';
  });

  check('currency markers are accepted before the number', function () {
    eq(line('₹499 netflix').draft.amount, 499);
    eq(line('Rs 99 chai').draft.amount, 99);
    eq(line('rs.150 auto').draft.amount, 150);
    eq(line('INR 75.50 parking').draft.amount, 75.5);
    return 'currency';
  });

  check('relative and explicit dates', function () {
    eq(line('200 lunch yesterday').draft.date, '2026-12-21');
    eq(line('200 lunch today').draft.date, TODAY);
    eq(line('499 netflix 12 dec').draft.date, '2026-12-12');
    eq(line('499 netflix dec 3').draft.date, '2026-12-03');
    eq(line('80 metro 15/11').draft.date, '2026-11-15');
    eq(line('80 metro 2026-10-01').draft.date, '2026-10-01');
    return 'dates';
  });

  check('a day later than today without a year means last year', function () {
    eq(line('500 gift 25 dec').draft.date, '2025-12-25');
    eq(Q.parseLine('100 tea yesterday', { today: '2026-03-01', accounts: ACCOUNTS }).draft.date, '2026-02-28');
    eq(Q.parseLine('100 tea yesterday', { today: '2024-03-01', accounts: ACCOUNTS }).draft.date, '2024-02-29');
    return 'year rollover and leap day';
  });

  check('impossible dates are not used', function () {
    const r = line('100 tea 31/02');
    eq(r.draft.date, TODAY);
    return 'falls back to today';
  });

  check('an account word picks the account and leaves the note', function () {
    const r = line('1.2k petrol yesterday hdfc');
    eq(r.draft.accountId, 'a1'); eq(r.draft.accountGuessed, false);
    eq(r.draft.note, 'petrol'); eq(r.draft.category, 'transport');
    eq(line('2000 amazon icici').draft.accountId, 'a2');
    return 'hdfc → a1';
  });

  check('filler words are trimmed from the note', function () {
    eq(line('250 on swiggy').draft.note, 'swiggy');
    eq(line('paid 400 for dinner').draft.note, 'dinner');
    eq(line('2000 amazon on hdfc 3rd dec').draft.note, 'amazon');
    eq(line('2000 amazon on hdfc 3rd dec').draft.date, '2026-12-03');
    return 'filler';
  });

  check('missing amount is reported, not guessed', function () {
    const r = line('swiggy dinner');
    eq(r.ok, false); ok(r.missing.indexOf('amount') >= 0, 'amount missing');
    eq(line('').ok, false);
    eq(line('0 tea').ok, false);
    return 'no amount';
  });

  check('no accounts means account is missing', function () {
    const r = Q.parseLine('250 swiggy', { today: TODAY, accounts: [] });
    eq(r.ok, false); ok(r.missing.indexOf('account') >= 0, 'account missing');
    return 'account missing';
  });

  check('user rules beat history and keywords', function () {
    const rules = [{ id: 'r1', pattern: 'swiggy', category: 'entertainment', type: 'any', enabled: true, priority: 1 }];
    eq(line('250 swiggy', { rules: rules }).draft.category, 'entertainment');
    eq(line('250 swiggy', { rules: rules }).draft.categorySource, 'rule');
    return 'rule wins';
  });

  check('history beats built-in keywords', function () {
    const idx = Q.indexHistory([
      { note: 'Swiggy Instamart', type: 'expense', category: 'shopping' },
      { note: 'swiggy instamart', type: 'expense', category: 'shopping' },
      { note: 'Swiggy instamart', type: 'expense', category: 'food' }
    ]);
    const r = line('300 swiggy instamart', { historyIndex: idx });
    eq(r.draft.category, 'shopping'); eq(r.draft.categorySource, 'history');
    return 'history wins';
  });

  check('unknown merchants fall back to other', function () {
    eq(line('900 xyzzy').draft.category, 'other');
    eq(line('900 salary-like').draft.category, 'salary');
    return 'defaults';
  });

  check('HDFC UPI debit SMS', function () {
    const r = sms('Rs.250.00 debited from a/c **1234 on 12-12-26 to VPA swiggy@icici (UPI Ref No 634512345678). Not you? Call 18002586161');
    eq(r.drafts.length, 1);
    const d = r.drafts[0];
    eq(d.amount, 250); eq(d.type, 'expense'); eq(d.date, '2026-12-12');
    eq(d.accountId, 'a1'); eq(d.note, 'swiggy'); eq(d.category, 'food');
    return 'hdfc upi';
  });

  check('HDFC multi-line "Sent" SMS', function () {
    const r = sms('Sent Rs.120.00\nFrom HDFC Bank A/C *1234\nTo ZOMATO LTD\nOn 14/12/26\nRef 634599991111\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808');
    eq(r.drafts.length, 1);
    eq(r.drafts[0].amount, 120); eq(r.drafts[0].note, 'ZOMATO LTD');
    eq(r.drafts[0].date, '2026-12-14'); eq(r.drafts[0].category, 'food'); eq(r.drafts[0].accountId, 'a1');
    return 'multi-line';
  });

  check('ICICI debit with merchant credited', function () {
    const r = sms('ICICI Bank Acct XX234 debited for Rs 1,250.00 on 10-Dec-26; AMAZON credited. UPI:634512345678. Call 18002662 for dispute.');
    const d = r.drafts[0];
    eq(d.amount, 1250); eq(d.type, 'expense'); eq(d.date, '2026-12-10');
    eq(d.note, 'AMAZON'); eq(d.category, 'shopping'); eq(d.accountId, 'a1');
    return 'icici';
  });

  check('SBI UPI debit with no currency marker', function () {
    const r = sms('Dear UPI user A/C X1234 debited by 250.0 on date 12Dec26 trf to UBER INDIA Refno 634512345678. If not u? call 1800111109. -SBI');
    const d = r.drafts[0];
    eq(d.amount, 250); eq(d.date, '2026-12-12'); eq(d.note, 'UBER INDIA'); eq(d.category, 'transport');
    return 'sbi';
  });

  check('credit card spend ignores the available limit', function () {
    const r = sms('INR 2,499.00 spent on ICICI Bank Card XX5678 on 11-Dec-26 at FLIPKART. Avl Lmt: INR 1,00,000.00. If not you, call 1800 2662.');
    const d = r.drafts[0];
    eq(d.amount, 2499); eq(d.accountId, 'a2'); eq(d.accountGuessed, false);
    eq(d.note, 'FLIPKART'); eq(d.category, 'shopping');
    return 'card';
  });

  check('salary credit becomes income with the payer name', function () {
    const r = sms('Rs 85,000.00 credited to your A/c XX1234 on 01-12-26 by NEFT from ACME CORP. Avl Bal Rs 1,20,000.00');
    const d = r.drafts[0];
    eq(d.type, 'income'); eq(d.amount, 85000); eq(d.date, '2026-12-01'); eq(d.note, 'ACME CORP');
    return 'credit';
  });

  check('Axis UPI path merchant', function () {
    const r = sms('INR 300.00 debited\nA/c no. XX1234\n12-12-26, 10:20:30\nUPI/P2M/634512345678/NETFLIX\nNot you? SMS BLOCK 1234 to 919951860002');
    eq(r.drafts[0].note, 'NETFLIX'); eq(r.drafts[0].category, 'entertainment'); eq(r.drafts[0].amount, 300);
    return 'axis';
  });

  check('card "thank you for using" format with ending digits', function () {
    const d = sms('Thank you for using your SBI Credit Card ending 5678 for Rs 1,999.00 at AMAZON on 12/12/26.').drafts[0];
    ok(d, 'parsed'); eq(d.type, 'expense'); eq(d.amount, 1999); eq(d.accountId, 'a2'); eq(d.note, 'AMAZON'); eq(d.date, '2026-12-12');
    return 'sbi card';
  });

  check('card spend with the merchant after "on"', function () {
    const d = sms('INR 499.00 spent using ICICI Bank Card XX5678 on 12-Dec-26 on NETFLIX. Avl Limit: INR 50,000.00').drafts[0];
    eq(d.amount, 499); eq(d.note, 'NETFLIX'); eq(d.category, 'entertainment'); eq(d.date, '2026-12-12');
    return 'icici on merchant';
  });

  check('ATM withdrawal reads the Info field', function () {
    const d = sms('Your A/c XX1234 is debited with INR 5,000.00 on 12Dec26. Info: ATM WDL MG ROAD. Avl Bal INR 10,000.00').drafts[0];
    eq(d.type, 'expense'); eq(d.amount, 5000); eq(d.note, 'ATM WDL MG ROAD'); eq(d.accountId, 'a1');
    return 'atm';
  });

  check('wallet payment "Paid Rs to X from"', function () {
    const d = sms('Paid Rs.120 to Chai Point from Paytm Balance. Updated Balance: Rs 500.').drafts[0];
    eq(d.amount, 120); eq(d.type, 'expense'); eq(d.note, 'Chai Point'); eq(d.category, 'food');
    return 'wallet';
  });

  check('refund credited to a card is income', function () {
    const d = sms('Refund of Rs 499.00 credited to your card XX5678 from FLIPKART on 10-12-26.').drafts[0];
    eq(d.type, 'income'); eq(d.amount, 499); eq(d.note, 'FLIPKART'); eq(d.accountId, 'a2');
    return 'refund';
  });

  check('credit from a VPA names the sender', function () {
    const d = sms('Your a/c no. XXXXX1234 is credited by Rs.2,500.00 on 01-12-26 by a/c linked to VPA rohan.k@okaxis (UPI Ref no 634512345670).').drafts[0];
    eq(d.type, 'income'); eq(d.amount, 2500); eq(d.note, 'rohan k'); eq(d.accountId, 'a1');
    return 'vpa credit';
  });

  check('OTP, promo, pending and balance-only messages are skipped', function () {
    const r = sms([
      '482913 is your OTP for txn of Rs 500 at AMAZON. Do not share.',
      'Get a personal loan of Rs 5,00,000 at 10.5%. Apply now!',
      'Rs 999 will be debited from your a/c XX1234 on 05-01-27 for NETFLIX autopay.',
      'Your a/c XX1234 Avl Bal is Rs 12,345.00 as of 12-12-26.'
    ].join('\n\n'));
    eq(r.drafts.length, 0);
    eq(r.skipped.map(function (s) { return s.reason; }).join(','), 'otp,no-transaction,pending,balance');
    return '4 skipped';
  });

  check('skipped entries carry only an index and a reason', function () {
    const r = sms('482913 is your OTP for login.');
    eq(JSON.stringify(Object.keys(r.skipped[0]).sort()), JSON.stringify(['index', 'reason']));
    return 'no message text';
  });

  check('drafts never contain the raw SMS text', function () {
    const raw = 'Rs.250.00 debited from a/c **1234 on 12-12-26 to VPA swiggy@icici (UPI Ref No 634512345678). Not you? Call 18002586161';
    const d = sms(raw).drafts[0];
    const blob = JSON.stringify(d);
    ok(blob.indexOf('Not you') < 0 && blob.indexOf('634512345678') < 0 && blob.indexOf('18002586161') < 0, 'raw text leaked');
    return 'merchant only';
  });

  check('several single-line messages without blank lines split correctly', function () {
    const r = sms('Rs 100 debited from a/c XX1234 on 01-12-26 to VPA chai@ybl.\nRs 200 debited from a/c XX1234 on 02-12-26 to VPA dominos@ybl.\nRs 300 spent on Card XX5678 at PVR on 03-12-26.');
    eq(r.drafts.length, 3);
    eq(r.drafts.map(function (d) { return d.amount; }).join(','), '100,200,300');
    eq(r.drafts[2].accountId, 'a2');
    return '3 messages';
  });

  check('unknown last-4 falls back and is flagged as guessed', function () {
    const d = sms('Rs 100 debited from a/c XX9999 on 01-12-26 to VPA chai@ybl.').drafts[0];
    eq(d.accountId, 'a3'); eq(d.accountGuessed, true);
    return 'guessed';
  });

  check('duplicates against saved records and within the batch', function () {
    const drafts = [
      { accountId: 'a1', type: 'expense', amount: 250, date: '2026-12-12' },
      { accountId: 'a1', type: 'expense', amount: 99, date: '2026-12-12' },
      { accountId: 'a1', type: 'expense', amount: 99, date: '2026-12-12' }
    ];
    const marked = Q.markDuplicates(drafts, [{ accountId: 'a1', type: 'expense', amount: 250, date: '2026-12-12T10:00:00' }]);
    eq(marked.map(function (d) { return d.duplicate; }).join(','), 'existing,,batch');
    ok(drafts[0].duplicate === undefined, 'input mutated');
    return 'existing + batch';
  });

  check('repeats returns the most frequent recent entries', function () {
    const tx = [
      { note: 'Chai', category: 'food', type: 'expense', amount: 20, date: '2026-12-20', accountId: 'a3' },
      { note: 'chai', category: 'food', type: 'expense', amount: 25, date: '2026-12-21', accountId: 'a3' },
      { note: 'Chai', category: 'food', type: 'expense', amount: 20, date: '2026-12-18', accountId: 'a3' },
      { note: 'Metro', category: 'transport', type: 'expense', amount: 40, date: '2026-12-19', accountId: 'a1' },
      { note: 'Metro', category: 'transport', type: 'expense', amount: 40, date: '2026-12-15', accountId: 'a1' },
      { note: 'Once', category: 'other', type: 'expense', amount: 1, date: '2026-12-15', accountId: 'a1' },
      { note: 'Old', category: 'other', type: 'expense', amount: 1, date: '2026-01-15', accountId: 'a1' },
      { note: 'Old', category: 'other', type: 'expense', amount: 1, date: '2026-01-16', accountId: 'a1' }
    ];
    const r = Q.repeats(tx, TODAY, 5);
    eq(r.length, 2); eq(r[0].note, 'chai'); eq(r[0].amount, 25); eq(r[0].count, 3); eq(r[1].note, 'Metro');
    return 'chai, metro';
  });

  check('message lists use the received day when the text has none', function () {
    const r = Q.parseMessages([
      { text: 'Paid Rs.120 to Chai Point from Paytm Balance.', date: '2026-11-03' },
      { text: 'Rs.250.00 debited from a/c **1234 on 12-12-26 to VPA swiggy@icici.', date: '2026-12-13' },
      { text: 'Your OTP is 123456', date: '2026-12-01' },
      { text: 'Hi, are we meeting today?', date: '2026-12-01' },
      { text: 'Paid Rs.50 to Tea from Paytm Balance.', date: '2027-05-01' }
    ], CTX);
    eq(r.considered, 5); eq(r.drafts.length, 3);
    eq(r.drafts[0].date, '2026-11-03'); eq(r.drafts[0].dateGuessed, false);
    eq(r.drafts[1].date, '2026-12-12');
    eq(r.drafts[2].date, TODAY);
    eq(JSON.stringify(r.skippedByReason), JSON.stringify({ otp: 1, 'no-transaction': 1 }));
    return '3 of 5';
  });

  check('message lists are capped and never throw', function () {
    const many = []; for (let i = 0; i < 5005; i += 1) many.push({ text: 'hello' });
    const r = Q.parseMessages(many, CTX);
    eq(r.truncated, true); eq(r.considered, 5000);
    eq(Q.parseMessages(null, CTX).drafts.length, 0);
    eq(Q.parseMessages([null, 1, {}, { text: 'hi' }], CTX).considered, 1);
    return 'capped';
  });

  check('hostile input never throws', function () {
    [null, undefined, 42, {}, [], 'x'.repeat(50000)].forEach(function (v) {
      Q.parseLine(v, CTX); Q.parseSms(v, CTX);
    });
    eq(Q.parseLine('100 tea', { accounts: ACCOUNTS }).ok, false);
    eq(Q.parseSms('Rs 100 debited', {}).drafts.length, 0);
    return 'safe';
  });

  eq(new Set(results.map(function (row) { return row.name; })).size, results.length, 'duplicate check names');
  eq(results.length, EXPECTED_CHECKS, 'test registry changed');

  const passed = results.filter(function (row) { return row.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (row) {
    return '<p><strong style="color:var(--' + (row.ok ? 'positive' : 'negative') + ')">' +
      (row.ok ? 'PASS' : 'FAIL') + '</strong> · ' + row.name + '<br><span class="dash-card-sub">' +
      String(row.detail).replace(/[<>&]/g, '') + '</span></p>';
  }).join('');
})();
