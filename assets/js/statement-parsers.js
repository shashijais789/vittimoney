// statement-parsers.js — conservative, client-side statement parsers.
// Pure module: no network, no storage, no DOM. Exposed as VMStatementParsers.
// A file is only accepted when a complete, named header signature matches.

(function () {
  'use strict';

  const LIMITS = Object.freeze({ maxBytes: 10 * 1024 * 1024, maxRows: 5000 });

  const HEADERS = {
    bank: {
      date: ['date', 'txn date', 'transaction date', 'tran date', 'trans date', 'txn dt', 'posting date', 'value date', 'value dt'],
      desc: ['description', 'narration', 'particulars', 'transaction details', 'details', 'remarks', 'transaction remarks', 'transaction description', 'merchant'],
      money: ['debit', 'withdrawal', 'withdrawals', 'withdrawal amount', 'withdrawal amt', 'withdrawal amount inr', 'debit amount', 'debit amt', 'dr', 'credit', 'deposit', 'deposits', 'deposit amount', 'deposit amt', 'deposit amount inr', 'credit amount', 'credit amt', 'cr', 'amount', 'txn amount', 'transaction amount', 'inr amount', 'amount inr', 'amount rs'],
      balance: ['balance', 'closing balance', 'running balance', 'available balance', 'balance inr', 'balance amt', 'closing bal'],
      reference: ['reference', 'ref', 'ref no', 'chq ref no', 'ref no cheque no', 'cheque number', 'chq no', 'utr', 'txn id', 'transaction id']
    },
    creditCard: {
      date: ['date', 'transaction date', 'posting date'],
      desc: ['description', 'merchant', 'transaction details', 'particulars', 'details'],
      money: ['amount', 'transaction amount', 'inr amount', 'debit amount', 'credit', 'credit amount', 'cr amount', 'payment', 'refund']
    },
    loan: {
      date: ['date', 'emi date', 'payment date'],
      principal: ['principal', 'principal amount', 'principal paid'],
      interest: ['interest', 'interest amount', 'interest paid'],
      outstanding: ['outstanding', 'balance', 'principal outstanding', 'outstanding principal'],
      rate: ['rate', 'roi', 'interest rate', 'annual rate'],
      emi: ['emi', 'monthly emi', 'installment', 'instalment'],
      months: ['months remaining', 'tenure months', 'remaining months', 'months', 'remaining tenure'],
      years: ['tenure years', 'term years', 'years remaining']
    },
    ppf: {
      fy: ['financial year', 'fy', 'year'],
      open: ['opening balance', 'opening', 'op balance'],
      contrib: ['contribution', 'deposit', 'amount deposited', 'contribution amount'],
      interest: ['interest', 'interest credited', 'interest amount'],
      close: ['closing balance', 'closing', 'cl balance']
    },
    epf: {
      fy: ['financial year', 'fy', 'year', 'month'],
      emp: ['employee', "employee's share", 'employee share', 'ee share'],
      empr: ['employer', "employer's share", 'employer share', 'er share'],
      interest: ['interest', 'interest credited'],
      close: ['closing balance', 'closing', 'balance']
    }
  };

  const SIGNATURES = [
    {
      type: 'bank-csv',
      label: 'Date + Description + Debit/Credit/Amount + Balance',
      groups: ['date', 'desc', 'money', 'balance']
    },
    {
      type: 'credit-card-csv',
      label: 'Date + Merchant/Description + Amount + card metadata',
      groups: ['date', 'desc', 'money'],
      meta: /card|statement date|total due|min(imum)? due/i
    },
    {
      type: 'home-loan-csv',
      label: 'Date + Principal + Interest + Outstanding + Rate',
      groups: ['date', 'principal', 'interest', 'outstanding', 'rate']
    },
    {
      type: 'ppf-csv',
      label: 'Financial Year + Opening Balance + Contribution + Interest + Closing Balance',
      groups: ['fy', 'open', 'contrib', 'interest', 'close']
    },
    {
      type: 'epf-csv',
      label: 'Financial Year + Employee Share + Employer Share + Interest + Closing Balance',
      groups: ['fy', 'emp', 'empr', 'interest', 'close']
    },
    {
      // Last resort: many exports have no balance column. Scored lower (no
      // continuity check), so the preview always asks for a review.
      type: 'bank-csv',
      label: 'Date + Description + Debit/Credit/Amount',
      groups: ['date', 'desc', 'money']
    }
  ];
  const BANK_LOOSE = SIGNATURES[SIGNATURES.length - 1];

  const SOURCE_KIND = {
    'bank-csv': 'bank-csv',
    'credit-card-csv': 'bank-csv',
    'home-loan-csv': 'bank-csv',
    'ppf-csv': 'ppf',
    'epf-csv': 'epf'
  };

  const CATEGORY_KEYWORDS = [
    ['salary', /salary|payroll|stipend|bonus credit|neft.*salary/i],
    ['food', /swiggy|zomato|restaurant|cafe|coffee|grocer|supermarket|food|dining|pizza|bakery/i],
    ['transport', /uber|ola|cab|taxi|metro|fuel|petrol|diesel|parking|railway|irctc|auto rickshaw/i],
    ['shopping', /amazon|flipkart|myntra|ajio|shop|store|mall|electronics|fashion/i],
    ['bills', /electricity|water|gas bill|internet|broadband|mobile|recharge|bill|insurance premium|rent/i],
    ['health', /pharmacy|medicine|hospital|clinic|doctor|health|diagnostic|lab test/i],
    ['entertainment', /netflix|prime video|spotify|movie|cinema|game|subscription|concert/i]
  ];

  function norm(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function detectDelimiter(text) {
    const line = String(text || '').split(/\r?\n/).find((l) => l.trim()) || '';
    const counts = [',', ';', '\t'].map((d) => ({ d, n: line.split(d).length - 1 }));
    counts.sort((a, b) => b.n - a.n);
    return counts[0].n > 0 ? counts[0].d : ',';
  }

  function parseCsv(text) {
    const rows = [];
    const delim = detectDelimiter(text);
    const s = String(text || '');
    let i = 0, field = '', row = [], inQuotes = false;
    while (i < s.length) {
      const c = s[i];
      if (inQuotes) {
        if (c === '"') {
          if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"') { inQuotes = true; i++; continue; }
      if (c === delim) { row.push(field); field = ''; i++; continue; }
      if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some((v) => String(v).trim() !== '')) rows.push(row);
        row = []; i++; continue;
      }
      field += c; i++;
    }
    row.push(field);
    if (row.some((v) => String(v).trim() !== '')) rows.push(row);
    return rows;
  }

  function findCol(headers, candidates) {
    const normalised = headers.map(norm);
    for (const candidate of candidates) {
      const idx = normalised.indexOf(norm(candidate));
      if (idx >= 0) return idx;
    }
    return -1;
  }

  function parseMoney(raw) {
    if (raw == null || String(raw).trim() === '') return null;
    let s = String(raw).trim();
    let sign = 1;
    // Read CR/DR from the original text: stripping separators first turns
    // `1,234.56 CR` into `1234.56CR`, losing the word boundary that marked
    // the suffix, so the marker would be parsed as part of the number.
    const marker = s.match(/(CR|DR)\s*$/i) || s.match(/\b(CR|DR)\b/i);
    if (marker) {
      sign = /^DR$/i.test(marker[1]) ? -1 : 1;
      s = s.replace(marker[0], '');
    }
    s = s.replace(/[₹$,\s]/g, '');
    if (!s) return null;
    if (/^\(.*\)$/.test(s)) { sign = -sign; s = s.slice(1, -1); }
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * sign * 100) / 100;
  }

  function isoFrom(y, month, day) {
    const check = new Date(Date.UTC(y, month - 1, day));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return null;
    return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  // "Nov", "Sept", "November" — a prefix of a real month name, 3+ letters.
  function monthNumber(name) {
    const n = String(name || '').toLowerCase();
    if (n.length < 3) return 0;
    const i = MONTH_NAMES.findIndex((full) => full.startsWith(n));
    return i >= 0 ? i + 1 : 0;
  }

  function fullYear(text) {
    const y = parseInt(text, 10);
    return text.length === 2 ? 2000 + y : y;
  }

  // Day/month order of a whole file: only when its numeric dates agree
  // (some day above 12, none contradicting). Otherwise null = ask.
  const NUMERIC_DATE = /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})\b/g;
  function inferDateOrder(text) {
    let dmy = 0, mdy = 0;
    for (const m of String(text || '').matchAll(NUMERIC_DATE)) {
      const a = Number(m[1]), b = Number(m[2]);
      if (a > 12 && b <= 12) dmy++;
      else if (b > 12 && a <= 12) mdy++;
    }
    if (dmy && !mdy) return 'DMY';
    if (mdy && !dmy) return 'MDY';
    return null;
  }

  function withDateOrder(text, opts) {
    const o = Object.assign({}, opts || {});
    if (!o.locale || o.locale === 'auto') {
      const inferred = inferDateOrder(text);
      if (inferred) o.locale = inferred;
    }
    return o;
  }

  function toIsoDate(raw, opts) {
    // A trailing time ("15/11/2026 10:22:01") is not part of the day.
    const s = String(raw || '').trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?$/i, '');
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [y, m, d] = s.split('-').map(Number);
      return isoFrom(y, m, d);
    }
    // "02-Nov-2026", "2 Nov 26", "02/Nov/2026"
    const named = s.match(/^(\d{1,2})[\s\/-]+([A-Za-z]{3,9})[\s\/,-]+(\d{4}|\d{2})$/);
    if (named) {
      const month = monthNumber(named[2]);
      return month ? isoFrom(fullYear(named[3]), month, Number(named[1])) : null;
    }
    // "Nov 2, 2026"
    const us = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
    if (us) {
      const month = monthNumber(us[1]);
      return month ? isoFrom(Number(us[3]), month, Number(us[2])) : null;
    }
    const match = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})$/);
    if (!match) return null;
    const a = parseInt(match[1], 10), b = parseInt(match[2], 10), y = fullYear(match[3]);
    let day, month;
    if (opts && (opts.locale === 'US' || opts.locale === 'MDY')) { month = a; day = b; }
    else if (opts && (opts.locale === 'DMY' || opts.locale === 'UK')) { day = a; month = b; }
    else if (a > 12 && b <= 12) { day = a; month = b; }
    else if (b > 12 && a <= 12) { day = b; month = a; }
    else if (a === b) { day = a; month = b; }
    else return null; // ambiguous without an explicit locale declaration
    return isoFrom(y, month, day);
  }

  function findAmbiguousDates(text, opts) {
    // A declared locale makes both components deterministic, so there is
    // nothing ambiguous left to reject.
    const o = withDateOrder(text, opts);
    if (o.locale === 'US' || o.locale === 'MDY' || o.locale === 'DMY' || o.locale === 'UK') return [];
    const matches = String(text || '').match(NUMERIC_DATE) || [];
    return matches.filter((value) => {
      const [a, b] = value.split(/[\/.-]/).map(Number);
      return a <= 12 && b <= 12 && a !== b;
    });
  }

  function redact(text) {
    let s = String(text == null ? '' : text);
    s = s.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '••email••');
    s = s.replace(/\b[A-Za-z0-9._-]+@[A-Za-z]{2,}\b/g, '••upi••');
    s = s.replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '••PAN••');
    s = s.replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/gi, '••IFSC••');
    s = s.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '••');
    s = s.replace(/\b\d{10,12}\b/g, '••');
    s = s.replace(/\b\d{6,}\b/g, '••');
    if (s.length > 80) s = s.slice(0, 77) + '…';
    return s.trim();
  }

  function isRedacted(value) {
    const s = String(value || '');
    return !/\b\d{6,}\b/.test(s) && !/\b[A-Z]{5}\d{4}[A-Z]\b/i.test(s) &&
      !/\b[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b/i.test(s);
  }

  function categorise(note) {
    const text = String(note || '');
    for (const [category, pattern] of CATEGORY_KEYWORDS) {
      if (pattern.test(text)) return category;
    }
    return 'other';
  }

  function extractMaskedId(text) {
    const match = String(text || '').match(/(?:\*{2,4}|X{2,4}|••)[\s-]?(\d{3,4})/i);
    return match ? '••' + match[1] : '';
  }

  function extractStatementMarker(text) {
    const match = String(text || '').match(/(statement of account|account statement|transaction summary|passbook)/i);
    return match ? match[1] : '';
  }

  function inferInstitution(text, fallback) {
    const known = /(HDFC Bank|ICICI Bank|State Bank of India|Axis Bank|Bank of Baroda|Punjab National Bank|Canara Bank|Union Bank|IndusInd Bank|Yes Bank|Kotak Mahindra Bank|HDFC|ICICI|SBI)/i;
    const match = String(text || '').match(known);
    return match ? match[1] : fallback;
  }

  function monthFromDate(value) {
    const iso = toIsoDate(value);
    return iso ? iso.slice(0, 7) : '';
  }

  function monthFromFy(value) {
    const s = String(value || '').trim();
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return s; // already an explicit month
    const match = s.match(/\b(\d{4})\s*[-/]\s*(\d{2}|20\d{2})\b/);
    if (!match) return '';
    const start = Number(match[1]);
    const end = match[2].length === 2 ? 2000 + Number(match[2]) : Number(match[2]);
    // Indian financial years end in March of the second year. Anything else
    // is unknown and must never leak an invalid YYYY-MM into metadata.
    if (!(end >= 2000) || end - start !== 1) return '';
    return end + '-03';
  }

  function locateHeader(rows, signature) {
    const groups = signature.groups.map((group) => HEADERS[signature.type === 'bank-csv' ? 'bank'
      : signature.type === 'credit-card-csv' ? 'creditCard'
      : signature.type === 'home-loan-csv' ? 'loan'
      : signature.type === 'ppf-csv' ? 'ppf' : 'epf'][group]);
    const limit = Math.min(rows.length, 30);
    for (let i = 0; i < limit; i++) {
      const headers = rows[i].map(norm);
      if (groups.every((candidates) => candidates.some((c) => headers.includes(norm(c))))) return i;
    }
    return -1;
  }

  function missingGroups(signature) {
    return signature.label || signature.groups.join(', ');
  }

  function detectType(name, text) {
    const rows = parseCsv(text);
    if (!rows.length) return { ok: false, reason: 'Empty file or no rows found.' };
    for (const signature of SIGNATURES) {
      const headerIndex = locateHeader(rows, signature);
      if (headerIndex < 0) continue;
      if (signature.meta && !signature.meta.test(String(text || ''))) continue;
      return {
        ok: true,
        type: signature.type,
        sourceKind: SOURCE_KIND[signature.type],
        headerIndex,
        filenameHint: /(bank|card|loan|ppf|epf|statement)/i.test(String(name || ''))
      };
    }
    return {
      ok: false,
      reason: 'Unrecognized statement layout. Required column groups: ' + SIGNATURES.map(missingGroups).join('; ') + '.'
    };
  }

  function clamp01(value) {
    return Math.max(0, Math.min(1, Number(value) || 0));
  }

  function score(type, opts) {
    const o = opts || {};
    let value = 35; // exact header signature
    if (o.hasMetadata) value += 15;
    value += Math.round(25 * clamp01(o.rowSuccessRate));
    if (o.continuity == null) value += 8;
    else value += Math.round(15 * clamp01(o.continuity));
    if (o.filenameHint) value += 10;
    return Math.max(0, Math.min(100, value));
  }

  function balanceContinuity(rows) {
    const withBalance = rows
      .filter((r) => Number.isFinite(r.balance))
      .slice()
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (withBalance.length < 2) return null;
    let ok = 0;
    for (let i = 1; i < withBalance.length; i++) {
      const previous = withBalance[i - 1], current = withBalance[i];
      const delta = current.type === 'income' ? current.amount : -current.amount;
      if (Math.abs(previous.balance + delta - current.balance) <= 0.01) ok++;
    }
    return ok / (withBalance.length - 1);
  }

  function isSeparatorRow(row) {
    return row.every((cell) => /^[\s*=_~-]*$/.test(String(cell || '')));
  }

  function parseBankCsv(text, opts) {
    opts = withDateOrder(text, opts);
    const rows = parseCsv(text);
    let headerIndex = opts.headerIndex != null ? opts.headerIndex : locateHeader(rows, SIGNATURES[0]);
    if (headerIndex < 0 && opts.headerIndex == null) headerIndex = locateHeader(rows, BANK_LOOSE);
    if (headerIndex < 0 || headerIndex >= rows.length) return { ok: false, error: 'Missing required bank columns (date, description, debit/credit or amount).' };
    if (opts.columns) return parseMappedRows(text, rows, headerIndex, opts);
    const headers = rows[headerIndex];
    const di = findCol(headers, HEADERS.bank.date);
    const dei = findCol(headers, HEADERS.bank.desc);
    const dbi = findCol(headers, ['debit', 'withdrawal', 'withdrawals', 'withdrawal amount', 'withdrawal amt', 'withdrawal amount inr', 'debit amount', 'debit amt', 'dr']);
    const cri = findCol(headers, ['credit', 'deposit', 'deposits', 'deposit amount', 'deposit amt', 'deposit amount inr', 'credit amount', 'credit amt', 'cr']);
    const ami = findCol(headers, ['amount', 'txn amount', 'transaction amount', 'inr amount', 'amount inr', 'amount rs']);
    const bi = findCol(headers, HEADERS.bank.balance);
    const refi = findCol(headers, HEADERS.bank.reference);
    // A separate Dr/Cr column gives the direction of an unsigned amount.
    const dci = findCol(headers, ['dr cr', 'cr dr', 'debit credit', 'transaction type', 'txn type', 'type']);

    const out = [];
    let parseErrors = 0, considered = 0;
    for (let r = headerIndex + 1; r < rows.length; r++) {
      const row = rows[r];
      if (isSeparatorRow(row)) continue;
      const moneyCells = [dbi, cri, ami].filter((i) => i >= 0 && String(row[i] || '').trim() !== '');
      if (!moneyCells.length) continue; // balance carry-forward row, not a transaction
      considered++;
      const date = toIsoDate(row[di], opts);
      if (!date) { parseErrors++; continue; }
      const note = redact(row[dei] || '');
      let amount = 0, type = 'expense';
      const amountText = ami >= 0 ? String(row[ami] || '').trim() : '';
      const parsed = amountText !== '' ? parseMoney(row[ami]) : null;
      if (amountText !== '' && parsed == null) { parseErrors++; continue; }
      const credit = cri >= 0 ? parseMoney(row[cri]) : null;
      const debit = dbi >= 0 ? parseMoney(row[dbi]) : null;
      const direction = dci >= 0 ? String(row[dci] || '').trim().toLowerCase() : '';
      if (parsed != null && Math.abs(parsed) > 0 && /^(dr|debit|d|cr|credit|c)$/.test(direction)) {
        amount = Math.abs(parsed);
        type = /^(cr|credit|c)$/.test(direction) ? 'income' : 'expense';
      } else if (parsed != null && Math.abs(parsed) > 0) {
        amount = Math.abs(parsed);
        type = parsed >= 0 ? 'income' : 'expense';
      } else if (credit != null && Math.abs(credit) > 0) {
        // A `0.00` amount cell is often a placeholder; prefer a real value in
        // the dedicated debit/credit columns over that zero.
        amount = Math.abs(credit);
        type = 'income';
      } else if (debit != null && Math.abs(debit) > 0) {
        amount = Math.abs(debit);
        type = 'expense';
      } else if (parsed != null) {
        amount = 0;
        type = parsed >= 0 ? 'income' : 'expense';
      } else {
        parseErrors++;
        continue;
      }
      const reference = refi >= 0 ? redact(row[refi] || '') : '';
      out.push({
        date, note, amount, type,
        balance: bi >= 0 ? parseMoney(row[bi]) : null,
        reference, category: categorise(note)
      });
    }
    if (!out.length) return { ok: false, error: 'No valid transaction rows could be parsed.' };
    const continuity = balanceContinuity(out);
    const confidence = score('bank-csv', {
      hasMetadata: Boolean(extractMaskedId(text) || extractStatementMarker(text) || /statement period/i.test(text)),
      rowSuccessRate: considered ? out.length / considered : 0,
      continuity,
      filenameHint: opts.filenameHint
    });
    return { ok: true, type: 'bank-csv', rows: out, parseErrors, confidence, continuity };
  }

  // Columns the person chose for a layout detection did not recognise.
  // columns = { date, desc, debit, credit, amount, direction, balance } as
  // column indexes (-1 = none). Same conservative row rules as parseBankCsv.
  function parseMappedRows(text, rows, headerIndex, opts) {
    const c = opts.columns || {};
    const col = (key) => (Number.isInteger(c[key]) && c[key] >= 0 ? c[key] : -1);
    const di = col('date'), dei = col('desc'), dbi = col('debit'), cri = col('credit');
    const ami = col('amount'), dci = col('direction'), bi = col('balance');
    if (di < 0 || dei < 0 || (dbi < 0 && cri < 0 && ami < 0)) {
      return { ok: false, error: 'Choose the date, description and at least one money column.' };
    }
    const out = [];
    let parseErrors = 0, considered = 0;
    for (let r = headerIndex + 1; r < rows.length; r++) {
      const row = rows[r];
      if (isSeparatorRow(row)) continue;
      const cell = (i) => (i >= 0 ? String(row[i] || '').trim() : '');
      if (!cell(dbi) && !cell(cri) && !cell(ami)) continue;
      considered++;
      const date = toIsoDate(cell(di), opts);
      if (!date) { parseErrors++; continue; }
      const debit = cell(dbi) ? parseMoney(cell(dbi)) : null;
      const credit = cell(cri) ? parseMoney(cell(cri)) : null;
      const signed = cell(ami) ? parseMoney(cell(ami)) : null;
      if ((cell(dbi) && debit == null) || (cell(cri) && credit == null) || (cell(ami) && signed == null)) { parseErrors++; continue; }
      const direction = cell(dci).toLowerCase();
      let amount, type;
      if (signed != null && Math.abs(signed) > 0) {
        amount = Math.abs(signed);
        if (/^(cr|credit|c)$/.test(direction)) type = 'income';
        else if (/^(dr|debit|d)$/.test(direction)) type = 'expense';
        else type = signed >= 0 ? 'income' : 'expense';
      } else if (credit != null && Math.abs(credit) > 0) {
        amount = Math.abs(credit); type = 'income';
      } else if (debit != null && Math.abs(debit) > 0) {
        amount = Math.abs(debit); type = 'expense';
      } else {
        continue; // all-zero row
      }
      const note = redact(cell(dei));
      out.push({
        date, note, amount, type,
        balance: bi >= 0 ? parseMoney(cell(bi)) : null,
        reference: '', category: categorise(note)
      });
    }
    if (!out.length) return { ok: false, error: 'No rows could be read with those columns. Check the header row and the date column.' };
    const continuity = balanceContinuity(out);
    // Never above 84: a mapped layout always shows "Review required".
    const confidence = Math.min(84, score('bank-csv', {
      hasMetadata: false,
      rowSuccessRate: considered ? out.length / considered : 0,
      continuity,
      filenameHint: opts.filenameHint
    }));
    return {
      ok: true, type: 'bank-csv', rows: out, parseErrors, confidence, continuity,
      note: 'You chose the columns for this file. Check the amounts and directions before saving.'
    };
  }

  // For the mapping step: the likely header row (first of the first 30 rows
  // with 3+ text cells) and best guesses for each column.
  function suggestMapping(text) {
    const rows = parseCsv(text);
    const limit = Math.min(rows.length, 30);
    let headerIndex = 0;
    for (let i = 0; i < limit; i++) {
      const texty = rows[i].filter((v) => /[a-z]/i.test(String(v || '')) && parseMoney(v) == null && !toIsoDate(v, { locale: 'DMY' }));
      if (texty.length >= 3) { headerIndex = i; break; }
    }
    const headers = rows[headerIndex] || [];
    return {
      headerIndex,
      rowCount: rows.length,
      columns: {
        date: findCol(headers, HEADERS.bank.date),
        desc: findCol(headers, HEADERS.bank.desc),
        debit: findCol(headers, ['debit', 'withdrawal', 'withdrawals', 'withdrawal amount', 'withdrawal amt', 'debit amount', 'dr']),
        credit: findCol(headers, ['credit', 'deposit', 'deposits', 'deposit amount', 'deposit amt', 'credit amount', 'cr']),
        amount: findCol(headers, ['amount', 'txn amount', 'transaction amount', 'inr amount', 'amount inr']),
        direction: findCol(headers, ['dr cr', 'cr dr', 'debit credit', 'transaction type', 'txn type', 'type']),
        balance: findCol(headers, HEADERS.bank.balance)
      }
    };
  }

  function parseCreditCardCsv(text, opts) {
    opts = withDateOrder(text, opts);
    const rows = parseCsv(text);
    const signature = SIGNATURES[1];
    const headerIndex = opts.headerIndex != null ? opts.headerIndex : locateHeader(rows, signature);
    if (headerIndex < 0 || !signature.meta.test(String(text || ''))) {
      return { ok: false, error: 'Missing credit-card columns or statement metadata.' };
    }
    const headers = rows[headerIndex];
    const di = findCol(headers, HEADERS.creditCard.date);
    const dei = findCol(headers, HEADERS.creditCard.desc);
    const ami = findCol(headers, ['amount', 'transaction amount', 'inr amount', 'debit amount']);
    const cri = findCol(headers, ['credit', 'credit amount', 'cr amount', 'payment', 'refund']);
    const out = [];
    let parseErrors = 0, considered = 0;
    for (let r = headerIndex + 1; r < rows.length; r++) {
      const row = rows[r];
      const hasMoney = [ami, cri].some((i) => i >= 0 && String(row[i] || '').trim() !== '');
      if (!hasMoney) continue;
      considered++;
      const date = toIsoDate(row[di], opts);
      if (!date) { parseErrors++; continue; }
      const note = redact(row[dei] || '');
      let amount = 0, type = 'expense';
      if (ami >= 0 && String(row[ami] || '').trim() !== '') {
        const parsed = parseMoney(row[ami]);
        if (parsed == null) { parseErrors++; continue; }
        amount = Math.abs(parsed);
        type = parsed < 0 ? 'income' : 'expense';
      } else {
        const credit = parseMoney(row[cri]);
        if (credit == null) { parseErrors++; continue; }
        amount = Math.abs(credit);
        type = 'income';
      }
      out.push({ date, note, amount, type, reference: '', category: categorise(note) });
    }
    if (!out.length) return { ok: false, error: 'No valid rows parsed.' };
    const confidence = score('credit-card-csv', {
      hasMetadata: true,
      rowSuccessRate: considered ? out.length / considered : 0,
      continuity: null,
      filenameHint: opts.filenameHint
    });
    return { ok: true, type: 'credit-card-csv', rows: out, parseErrors, confidence, continuity: null };
  }

  function lastDataRow(rows, headerIndex) {
    for (let i = rows.length - 1; i > headerIndex; i--) {
      if (rows[i].some((v) => String(v || '').trim() !== '')) return rows[i];
    }
    return null;
  }

  function monthsFromEmi(outstanding, annualRate, emi) {
    if (!(outstanding > 0) || !(annualRate > 0) || !(emi > 0)) return 0;
    const monthlyRate = annualRate / 100 / 12;
    if (emi <= outstanding * monthlyRate) return 0;
    const ratio = Math.max(0.000001, 1 - (outstanding * monthlyRate) / emi);
    return Math.ceil(-Math.log(ratio) / Math.log(1 + monthlyRate));
  }

  function parseHomeLoanCsv(text, opts) {
    opts = opts || {};
    const rows = parseCsv(text);
    const headerIndex = opts.headerIndex != null ? opts.headerIndex : locateHeader(rows, SIGNATURES[2]);
    if (headerIndex < 0) return { ok: false, error: 'Missing required loan columns (date, principal, interest, outstanding, rate).' };
    const headers = rows[headerIndex];
    const cols = {
      date: findCol(headers, HEADERS.loan.date),
      principal: findCol(headers, HEADERS.loan.principal),
      interest: findCol(headers, HEADERS.loan.interest),
      outstanding: findCol(headers, HEADERS.loan.outstanding),
      rate: findCol(headers, HEADERS.loan.rate),
      emi: findCol(headers, HEADERS.loan.emi),
      months: findCol(headers, HEADERS.loan.months),
      years: findCol(headers, HEADERS.loan.years)
    };
    const last = lastDataRow(rows, headerIndex);
    if (!last) return { ok: false, error: 'No loan summary rows found.' };
    const outstanding = parseMoney(last[cols.outstanding]) || 0;
    if (outstanding <= 0) return { ok: false, error: 'Cannot determine outstanding principal.' };
    const annualRate = cols.rate >= 0 ? (parseMoney(last[cols.rate]) || 0) : 0;
    const principalPaid = parseMoney(last[cols.principal]) || 0;
    const interestPaid = parseMoney(last[cols.interest]) || 0;
    const monthlyEmi = cols.emi >= 0 ? (parseMoney(last[cols.emi]) || 0) : principalPaid + interestPaid;
    let monthsRemaining = cols.months >= 0 ? Math.round(parseMoney(last[cols.months]) || 0) : 0;
    if (cols.years >= 0 && !monthsRemaining) monthsRemaining = Math.round((parseMoney(last[cols.years]) || 0) * 12);
    if (!monthsRemaining) monthsRemaining = monthsFromEmi(outstanding, annualRate, monthlyEmi);
    if (!monthsRemaining) return { ok: false, error: 'Cannot determine months remaining.' };
    const date = cols.date >= 0 ? toIsoDate(last[cols.date], opts) : '';
    return {
      ok: true,
      type: 'home-loan-csv',
      summary: {
        lender: inferInstitution(text, 'Imported'),
        maskedId: extractMaskedId(text),
        outstanding, annualRate, monthlyEmi, monthsRemaining,
        principalPaid, interestPaid,
        startDate: date || new Date().toISOString().slice(0, 10),
        periodMonth: monthFromDate(date)
      },
      confidence: score('home-loan-csv', { hasMetadata: true, rowSuccessRate: 1, continuity: null, filenameHint: opts.filenameHint })
    };
  }

  function parsePpfCsv(text, opts) {
    opts = opts || {};
    const rows = parseCsv(text);
    const headerIndex = opts.headerIndex != null ? opts.headerIndex : locateHeader(rows, SIGNATURES[3]);
    if (headerIndex < 0) return { ok: false, error: 'Missing required PPF columns (FY, opening, contribution, interest, closing).' };
    const headers = rows[headerIndex];
    const last = lastDataRow(rows, headerIndex);
    if (!last) return { ok: false, error: 'No PPF summary rows found.' };
    const fyIndex = findCol(headers, HEADERS.ppf.fy);
    const fy = fyIndex >= 0 ? String(last[fyIndex] || '') : '';
    const opening = parseMoney(last[findCol(headers, HEADERS.ppf.open)]) || 0;
    const contrib = parseMoney(last[findCol(headers, HEADERS.ppf.contrib)]) || 0;
    const interest = parseMoney(last[findCol(headers, HEADERS.ppf.interest)]) || 0;
    const closing = parseMoney(last[findCol(headers, HEADERS.ppf.close)]) || 0;
    if (closing <= 0) return { ok: false, error: 'Invalid closing balance.' };
    return {
      ok: true,
      type: 'ppf-csv',
      summary: {
        maskedId: extractMaskedId(text), fy, opening, contrib, interest, closing,
        invested: interest > 0 ? Math.max(0, closing - interest) : Math.max(0, opening + contrib),
        periodMonth: monthFromFy(fy)
      },
      confidence: score('ppf-csv', { hasMetadata: true, rowSuccessRate: 1, continuity: null, filenameHint: opts.filenameHint })
    };
  }

  function parseEpfCsv(text, opts) {
    opts = opts || {};
    const rows = parseCsv(text);
    const headerIndex = opts.headerIndex != null ? opts.headerIndex : locateHeader(rows, SIGNATURES[4]);
    if (headerIndex < 0) return { ok: false, error: 'Missing required EPF columns (FY, employee, employer, interest, closing).' };
    const headers = rows[headerIndex];
    const last = lastDataRow(rows, headerIndex);
    if (!last) return { ok: false, error: 'No EPF summary rows found.' };
    const fyIndex = findCol(headers, HEADERS.epf.fy);
    const fy = fyIndex >= 0 ? String(last[fyIndex] || '') : '';
    const emp = parseMoney(last[findCol(headers, HEADERS.epf.emp)]) || 0;
    const empr = parseMoney(last[findCol(headers, HEADERS.epf.empr)]) || 0;
    const interest = parseMoney(last[findCol(headers, HEADERS.epf.interest)]) || 0;
    const closing = parseMoney(last[findCol(headers, HEADERS.epf.close)]) || 0;
    if (closing <= 0) return { ok: false, error: 'Invalid closing balance.' };
    return {
      ok: true,
      type: 'epf-csv',
      summary: {
        maskedId: extractMaskedId(text), fy, emp, empr, interest, closing,
        invested: interest > 0 ? Math.max(0, closing - interest) : Math.max(0, emp + empr),
        periodMonth: monthFromFy(fy)
      },
      confidence: score('epf-csv', { hasMetadata: true, rowSuccessRate: 1, continuity: null, filenameHint: opts.filenameHint })
    };
  }

  function fingerprint(txn) {
    const reference = String(txn.reference || '');
    const note = String(txn.note || '').slice(0, 40);
    return [txn.accountId || '', txn.date || '', String(Math.round((txn.amount || 0) * 100)), reference || note].join('|');
  }

  function normalise(type, result, text, opts) {
    if (!result || !result.ok) return result;
    const o = opts || {};
    const warning = [];
    if (result.confidence >= 60 && result.confidence < 85) warning.push('Review required: this layout matched only some signatures. Check every row before saving.');
    const parsed = {
      ok: true,
      type,
      sourceKind: SOURCE_KIND[type] || 'unknown',
      rows: [],
      summary: result.summary || {},
      confidence: result.confidence,
      warnings: warning.concat(result.note ? [result.note] : []),
      fileHash: o.fileHash || '',
      periodMonth: '',
      parseErrors: result.parseErrors || 0
    };
    if (type === 'bank-csv' || type === 'credit-card-csv') {
      parsed.rows = (result.rows || []).map((row) => Object.assign({}, row, {
        include: true,
        status: 'new',
        accountId: o.accountId || '',
        category: row.category || categorise(row.note)
      }));
      const last = parsed.rows[parsed.rows.length - 1] || {};
      parsed.periodMonth = monthFromDate(parsed.rows[0] && parsed.rows[0].date);
      parsed.summary = Object.assign({
        institution: inferInstitution(text, type === 'credit-card-csv' ? 'Credit card' : 'Bank'),
        maskedId: extractMaskedId(text),
        marker: extractStatementMarker(text),
        closingBalance: Number.isFinite(last.balance) ? last.balance : 0
      }, parsed.summary);
      if (type === 'credit-card-csv') parsed.summary.totalDue = parsed.summary.closingBalance;
    } else {
      parsed.summary = Object.assign({}, parsed.summary);
      parsed.periodMonth = parsed.summary.periodMonth || '';
      parsed.rows = [{
        include: true,
        status: 'new',
        summary: parsed.summary,
        note: parsed.summary.note || 'Review the extracted summary before saving.'
      }];
    }
    return parsed;
  }

  function validateBatch(text, parsed, opts) {
    const o = opts || {};
    const ambiguous = findAmbiguousDates(text, o);
    if (ambiguous.length) {
      return { ok: false, error: 'Ambiguous date ' + ambiguous[0] + '. Choose a date format in the import form or use YYYY-MM-DD.' };
    }
    if (!parsed || !parsed.ok) return parsed;
    const rowCount = parsed.rows ? parsed.rows.length : 0;
    if (rowCount > LIMITS.maxRows) {
      return { ok: false, error: 'Too many rows (max ' + LIMITS.maxRows + ').' };
    }
    if (parsed.confidence < 60) {
      return { ok: false, error: 'Low confidence (' + parsed.confidence + '). Only standard statement layouts are accepted.' };
    }
    return parsed;
  }

  async function sha256(text) {
    if (!window.crypto || !window.crypto.subtle) throw new Error('Secure context is required for import.');
    const bytes = new TextEncoder().encode(String(text || ''));
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function buildRollbackPlan(targets, accounts) {
    const balanceBefore = [];
    const seen = new Set();
    const writtenIds = {};
    for (const target of (targets || [])) {
      const store = target.store || 'documents';
      (writtenIds[store] = writtenIds[store] || []).push(target.id || (target.record && target.record.id) || '<new>');
      if (store === 'accounts' && (target.action === 'update' || target.id)) {
        const account = (accounts || []).find((a) => a.id === target.id);
        if (account && !seen.has(account.id)) {
          balanceBefore.push({ accountId: account.id, balance: account.balance || 0 });
          seen.add(account.id);
        }
      }
    }
    return { writtenIds, balanceBefore };
  }

  function rowCountBand(count) {
    const n = Math.max(0, Number(count) || 0);
    if (n === 0) return '0';
    if (n === 1) return '1';
    if (n <= 10) return '2-10';
    if (n <= 50) return '11-50';
    return '51+';
  }

  window.VMStatementParsers = {
    LIMITS,
    parseCsv,
    detectType,
    parseBankCsv,
    suggestMapping,
    parseCreditCardCsv,
    parseHomeLoanCsv,
    parsePpfCsv,
    parseEpfCsv,
    normalise,
    validateBatch,
    redact,
    isRedacted,
    categorise,
    fingerprint,
    findAmbiguousDates,
    extractMaskedId,
    toIsoDate,
    inferDateOrder,
    parseMoney,
    sha256,
    buildRollbackPlan,
    rowCountBand
  };
})();
