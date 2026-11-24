// statement-parsers.js — conservative, client-side CSV parsers for VittiMoney imports.
// Pure, DOM-free. Exposed as window.VMStatementParsers. No network, no storage.

(function () {
  'use strict';

  const BANK_HEADERS = {
    date: ['date', 'txn date', 'transaction date', 'value date', 'posting date'],
    desc: ['description', 'narration', 'particulars', 'transaction details', 'details', 'remarks', 'merchant'],
    debit: ['debit', 'withdrawal', 'withdrawal amount', 'dr'],
    credit: ['credit', 'deposit', 'deposit amount', 'cr'],
    amount: ['amount', 'txn amount', 'transaction amount', 'inr amount'],
    balance: ['balance', 'closing balance', 'running balance', 'available balance']
  };

  const CC_HEADERS = {
    date: ['date', 'transaction date', 'posting date'],
    desc: ['description', 'merchant', 'transaction details', 'particulars', 'details'],
    amount: ['amount', 'transaction amount', 'inr amount', 'debit amount'],
    credit: ['credit', 'credit amount', 'cr amount', 'payment', 'refund']
  };

  const LOAN_HEADERS = {
    date: ['date', 'emi date', 'payment date'],
    principal: ['principal', 'principal amount', 'principal paid'],
    interest: ['interest', 'interest amount', 'interest paid'],
    outstanding: ['outstanding', 'balance', 'principal outstanding', 'outstanding principal'],
    rate: ['rate', 'roi', 'interest rate', 'annual rate']
  };

  const PPF_HEADERS = {
    fy: ['financial year', 'fy', 'year'],
    open: ['opening balance', 'opening', 'op balance'],
    contrib: ['contribution', 'deposit', 'amount deposited', 'contribution amount'],
    interest: ['interest', 'interest credited', 'interest amount'],
    close: ['closing balance', 'closing', 'cl balance']
  };

  const EPF_HEADERS = {
    fy: ['financial year', 'fy', 'year', 'month'],
    emp: ['employee', "employee's share", 'employee share', 'ee share'],
    empr: ['employer', "employer's share", 'employer share', 'er share'],
    interest: ['interest', 'interest credited'],
    close: ['closing balance', 'closing', 'balance']
  };

  function norm(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function parseCsv(text) {
    const rows = [];
    let i = 0, field = '', row = [], inQ = false;
    const s = String(text || '');
    while (i < s.length) {
      const c = s[i];
      if (inQ) {
        if (c === '"') {
          if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQ = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"') { inQ = true; i++; continue; }
      if (c === ',') { row.push(field); field = ''; i++; continue; }
      if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some(v => String(v).trim() !== '')) rows.push(row);
        row = []; i++; continue;
      }
      field += c; i++;
    }
    row.push(field);
    if (row.some(v => String(v).trim() !== '')) rows.push(row);
    return rows;
  }

  function findCol(headers, candidates) {
    const normed = headers.map(h => norm(h));
    for (const c of candidates) {
      const idx = normed.indexOf(norm(c));
      if (idx >= 0) return idx;
    }
    return -1;
  }

  function parseMoney(raw) {
    if (raw == null || raw === '') return null;
    let s = String(raw).trim().replace(/₹|\$|,/g, '').replace(/\s+/g, '');
    let sign = 1;
    if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
    if (/\bCR\b/i.test(s)) sign = -1; // refund/credit context handled by caller; default keep
    s = s.replace(/\b(CR|DR)\b/gi, '');
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 100) / 100;
  }

  function toIsoDate(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    // YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    // DD/MM/YYYY or DD-MM-YYYY
    const m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    if (m) {
      const a = parseInt(m[1], 10), b = parseInt(m[2], 10), y = parseInt(m[3], 10);
      if (a > 12 && b <= 12) {
        const dd = String(a).padStart(2, '0'), mm = String(b).padStart(2, '0');
        return `${y}-${mm}-${dd}`;
      }
      if (b > 12 && a <= 12) {
        const dd = String(b).padStart(2, '0'), mm = String(a).padStart(2, '0');
        return `${y}-${mm}-${dd}`;
      }
      // Ambiguous (both <=12) — reject per plan
      return null;
    }
    return null;
  }

  function redact(text) {
    let s = String(text || '');
    s = s.replace(/\b\d{6,}\b/g, '••');
    s = s.replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '••PAN••');
    s = s.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '••');
    s = s.replace(/\b\d{10,12}\b/g, '••');
    if (s.length > 80) s = s.slice(0, 77) + '…';
    return s.trim();
  }

  function fingerprint(txn) {
    const ref = String(txn.reference || '');
    const desc = String(txn.note || '').slice(0, 40);
    return [txn.accountId || '', txn.date || '', String(Math.round((txn.amount || 0) * 100)), ref || desc].join('|');
  }

  function detectType(name, text) {
    const rows = parseCsv(text);
    if (!rows.length) return { ok: false, reason: 'Empty file or no rows found.' };
    const headers = rows[0].map(h => norm(h));
    const headerStr = headers.join(' ');

    const hasDate = BANK_HEADERS.date.some(d => headers.includes(norm(d)));
    const hasDesc = BANK_HEADERS.desc.some(d => headers.includes(norm(d)));
    const hasBal = BANK_HEADERS.balance.some(d => headers.includes(norm(d)));
    const hasDebit = BANK_HEADERS.debit.some(d => headers.includes(norm(d)));
    const hasCredit = BANK_HEADERS.credit.some(d => headers.includes(norm(d)));
    const hasAmount = BANK_HEADERS.amount.some(d => headers.includes(norm(d)));

    // Bank CSV
    if (hasDate && hasDesc && hasBal && (hasDebit || hasCredit || hasAmount)) {
      return { ok: true, type: 'bank-csv', sourceKind: 'bank-csv' };
    }
    // CC CSV
    if (hasDate && hasDesc && (hasAmount || hasCredit)) {
      if (/card|statement date|total due|min(imum)? due/i.test(text)) {
        return { ok: true, type: 'credit-card-csv', sourceKind: 'bank-csv' };
      }
    }
    // Loan CSV
    if (LOAN_HEADERS.principal.some(h => headers.includes(norm(h))) &&
        LOAN_HEADERS.interest.some(h => headers.includes(norm(h))) &&
        LOAN_HEADERS.outstanding.some(h => headers.includes(norm(h)))) {
      return { ok: true, type: 'home-loan-csv', sourceKind: 'bank-csv' };
    }
    // PPF CSV
    if (PPF_HEADERS.fy.some(h => headers.includes(norm(h))) &&
        PPF_HEADERS.open.some(h => headers.includes(norm(h))) &&
        PPF_HEADERS.close.some(h => headers.includes(norm(h)))) {
      return { ok: true, type: 'ppf-csv', sourceKind: 'ppf' };
    }
    // EPF CSV
    if (EPF_HEADERS.fy.some(h => headers.includes(norm(h))) &&
        EPF_HEADERS.emp.some(h => headers.includes(norm(h))) &&
        EPF_HEADERS.empr.some(h => headers.includes(norm(h)))) {
      return { ok: true, type: 'epf-csv', sourceKind: 'epf' };
    }

    return { ok: false, reason: 'Unrecognized statement layout. Only standard CSV formats with expected headers are supported.' };
  }

  function parseBankCsv(text, opts) {
    opts = opts || {};
    const rows = parseCsv(text);
    if (rows.length < 2) return { ok: false, error: 'No data rows found.' };
    const headers = rows[0];
    const di = findCol(headers, BANK_HEADERS.date);
    const dei = findCol(headers, BANK_HEADERS.desc);
    const dbi = findCol(headers, BANK_HEADERS.debit);
    const cri = findCol(headers, BANK_HEADERS.credit);
    const ami = findCol(headers, BANK_HEADERS.amount);
    const bi = findCol(headers, BANK_HEADERS.balance);
    if (di < 0 || dei < 0) return { ok: false, error: 'Missing required columns (date, description).' };
    if (bi < 0) return { ok: false, error: 'Missing balance column.' };
    if (dbi < 0 && cri < 0 && ami < 0) return { ok: false, error: 'Missing debit/credit/amount columns.' };

    const out = [];
    let parseErrors = 0;
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const date = toIsoDate(row[di]);
      if (!date) { parseErrors++; continue; }
      const desc = redact(row[dei] || '');
      let amount = 0, type = 'expense';
      if (ami >= 0 && row[ami]) {
        const a = parseMoney(row[ami]);
        if (a == null) { parseErrors++; continue; }
        amount = Math.abs(a);
        type = a >= 0 ? 'income' : 'expense';
      } else {
        const dr = dbi >= 0 ? parseMoney(row[dbi]) : null;
        const cr = cri >= 0 ? parseMoney(row[cri]) : null;
        if (cr != null && cr !== 0) { amount = Math.abs(cr); type = 'income'; }
        else if (dr != null && dr !== 0) { amount = Math.abs(dr); type = 'expense'; }
        else { parseErrors++; continue; }
      }
      const bal = bi >= 0 ? parseMoney(row[bi]) : null;
      out.push({ date, note: desc, amount, type, balance: bal, raw: row });
    }
    if (!out.length) return { ok: false, error: 'No valid transaction rows could be parsed.' };
    const rate = out.length / (rows.length - 1);
    const confidence = Math.round(Math.min(95, 40 + rate * 40 + (parseErrors === 0 ? 15 : 0)));
    return { ok: true, rows: out, parseErrors, confidence };
  }

  function parseCreditCardCsv(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) return { ok: false, error: 'No data rows found.' };
    const headers = rows[0];
    const di = findCol(headers, CC_HEADERS.date);
    const dei = findCol(headers, CC_HEADERS.desc);
    const ami = findCol(headers, CC_HEADERS.amount);
    const cri = findCol(headers, CC_HEADERS.credit);
    if (di < 0 || dei < 0 || (ami < 0 && cri < 0)) return { ok: false, error: 'Missing required columns (date, description, amount).' };
    const out = [];
    let parseErrors = 0;
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const date = toIsoDate(row[di]);
      if (!date) { parseErrors++; continue; }
      const desc = redact(row[dei] || '');
      let amount = 0, type = 'expense';
      if (ami >= 0 && row[ami] !== '') {
        const a = parseMoney(row[ami]);
        if (a == null) { parseErrors++; continue; }
        amount = Math.abs(a);
        type = a < 0 ? 'income' : 'expense'; // negative often means refund
      } else if (cri >= 0 && row[cri] !== '') {
        const cr = parseMoney(row[cri]);
        if (cr == null) { parseErrors++; continue; }
        amount = Math.abs(cr);
        type = 'income';
      } else { parseErrors++; continue; }
      out.push({ date, note: desc, amount, type });
    }
    if (!out.length) return { ok: false, error: 'No valid rows parsed.' };
    const confidence = Math.round(Math.min(90, 50 + (out.length / (rows.length - 1)) * 35));
    return { ok: true, rows: out, parseErrors, confidence };
  }

  function parseHomeLoanCsv(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) return { ok: false, error: 'No data rows found.' };
    const headers = rows[0];
    const pi = findCol(headers, LOAN_HEADERS.principal);
    const ii = findCol(headers, LOAN_HEADERS.interest);
    const oi = findCol(headers, LOAN_HEADERS.outstanding);
    if (pi < 0 || ii < 0 || oi < 0) return { ok: false, error: 'Missing required loan columns (principal, interest, outstanding).' };
    // Take the last row as summary snapshot
    const last = rows[rows.length - 1];
    const principal = parseMoney(last[pi]) || 0;
    const interest = parseMoney(last[ii]) || 0;
    const outstanding = parseMoney(last[oi]) || 0;
    if (outstanding <= 0) return { ok: false, error: 'Cannot determine outstanding principal.' };
    return {
      ok: true,
      summary: { principalPaid: principal, interestPaid: interest, outstanding },
      confidence: 75,
      note: 'Summary extracted from last row. Review and edit before saving.'
    };
  }

  function parsePpfCsv(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) return { ok: false, error: 'No data rows found.' };
    const headers = rows[0];
    const oi = findCol(headers, PPF_HEADERS.open);
    const ci = findCol(headers, PPF_HEADERS.contrib);
    const ii = findCol(headers, PPF_HEADERS.interest);
    const cli = findCol(headers, PPF_HEADERS.close);
    if (cli < 0) return { ok: false, error: 'Missing closing balance column.' };
    const last = rows[rows.length - 1];
    const opening = oi >= 0 ? (parseMoney(last[oi]) || 0) : 0;
    const contrib = ci >= 0 ? (parseMoney(last[ci]) || 0) : 0;
    const interest = ii >= 0 ? (parseMoney(last[ii]) || 0) : 0;
    const closing = parseMoney(last[cli]) || 0;
    if (closing <= 0) return { ok: false, error: 'Invalid closing balance.' };
    const invested = interest > 0 ? Math.max(0, closing - interest) : Math.max(0, opening + contrib);
    return {
      ok: true,
      summary: { opening, contrib, interest, closing, invested },
      confidence: 80
    };
  }

  function parseEpfCsv(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) return { ok: false, error: 'No data rows found.' };
    const headers = rows[0];
    const ei = findCol(headers, EPF_HEADERS.emp);
    const eri = findCol(headers, EPF_HEADERS.empr);
    const ii = findCol(headers, EPF_HEADERS.interest);
    const cli = findCol(headers, EPF_HEADERS.close);
    if (cli < 0) return { ok: false, error: 'Missing closing balance column.' };
    const last = rows[rows.length - 1];
    const emp = ei >= 0 ? (parseMoney(last[ei]) || 0) : 0;
    const empr = eri >= 0 ? (parseMoney(last[eri]) || 0) : 0;
    const interest = ii >= 0 ? (parseMoney(last[ii]) || 0) : 0;
    const closing = parseMoney(last[cli]) || 0;
    if (closing <= 0) return { ok: false, error: 'Invalid closing balance.' };
    const invested = interest > 0 ? Math.max(0, closing - interest) : Math.max(0, emp + empr);
    return {
      ok: true,
      summary: { emp, empr, interest, closing, invested },
      confidence: 75
    };
  }

  window.VMStatementParsers = {
    parseCsv,
    detectType,
    parseBankCsv,
    parseCreditCardCsv,
    parseHomeLoanCsv,
    parsePpfCsv,
    parseEpfCsv,
    redact,
    fingerprint,
    toIsoDate,
    parseMoney
  };
})();