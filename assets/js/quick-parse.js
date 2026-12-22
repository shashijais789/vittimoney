// quick-parse.js — pure, on-device parsing for quick capture.
// Turns one typed line ("250 swiggy", "+85000 salary", "1.2k petrol yesterday
// hdfc") or pasted bank / card / UPI SMS text into transaction drafts.
// Every result comes from the injected text and context only: no DOM,
// storage, network, timers or clock reads. Raw SMS text is never copied into a
// draft — a draft keeps only the merchant name as its note.
// Exposes window.VMQuickParse.

(function () {
  'use strict';

  const MAX_TEXT = 20000;
  const MAX_MESSAGES = 200;
  const MAX_NOTE = 60;
  const MAX_AMOUNT = 1e10;

  const MONTHS = Object.freeze({
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
  });
  const MONTH_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';

  // Built-in merchant hints, used only after the user's own rules and history.
  const KEYWORDS = Object.freeze([
    ['salary', ['salary', 'payroll']],
    ['food', ['swiggy', 'zomato', 'restaurant', 'cafe', 'dominos', 'pizza', 'mcdonald', 'kfc',
      'starbucks', 'blinkit', 'zepto', 'bigbasket', 'grocery', 'groceries', 'dmart', 'instamart',
      'food', 'lunch', 'dinner', 'breakfast', 'coffee', 'chai', 'snacks', 'bakery']],
    ['transport', ['uber', 'ola', 'rapido', 'petrol', 'fuel', 'diesel', 'metro', 'irctc',
      'railway', 'train', 'cab', 'taxi', 'parking', 'fastag', 'toll', 'indigo', 'flight', 'bus']],
    ['shopping', ['amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'meesho', 'croma',
      'decathlon', 'ikea', 'shopping', 'clothes', 'shoes']],
    ['bills', ['jio', 'airtel', 'vodafone', 'bsnl', 'electricity', 'bescom', 'tata power',
      'water bill', 'broadband', 'wifi', 'recharge', 'rent', 'maintenance', 'insurance', 'lic',
      'dth', 'tata play', 'gas cylinder', 'bill']],
    ['health', ['apollo', 'pharmacy', 'medplus', '1mg', 'pharmeasy', 'netmeds', 'hospital',
      'clinic', 'doctor', 'medicine', 'medicines', 'gym', 'cult.fit', 'dentist']],
    ['entertainment', ['netflix', 'prime video', 'hotstar', 'spotify', 'bookmyshow', 'pvr',
      'inox', 'movie', 'movies', 'youtube premium', 'zee5', 'sonyliv', 'concert']]
  ]);
  const INCOME_WORDS = Object.freeze(['salary', 'received', 'refund', 'credited', 'cashback',
    'interest', 'dividend', 'bonus', 'income', 'payroll', 'reimbursement']);
  const FILLER = new Set(['on', 'for', 'at', 'via', 'paid', 'spent', 'spend', 'to', 'from',
    'by', 'in', 'of', 'the', 'a', 'an', 'got']);

  // ---- tiny pure helpers -------------------------------------------------

  function pad(n) { return String(n).padStart(2, '0'); }

  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysIn(y, m) { return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }

  function validDay(y, m, d) {
    return Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d)
      && y >= 1900 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
  }

  function toIso(y, m, d) { return validDay(y, m, d) ? y + '-' + pad(m) + '-' + pad(d) : ''; }

  function canonicalDay(value) {
    if (window.VMCalendarDay && typeof window.VMCalendarDay.day === 'function') {
      return window.VMCalendarDay.day(value);
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof value === 'string' ? value : '');
    return m ? toIso(+m[1], +m[2], +m[3]) : '';
  }

  function parts(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  }

  // Integer day arithmetic (days since 1970-01-01), no Date objects.
  function toDays(y, m, d) {
    const yy = m <= 2 ? y - 1 : y;
    const era = Math.floor(yy / 400);
    const yoe = yy - era * 400;
    const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  function fromDays(z) {
    z += 719468;
    const era = Math.floor(z / 146097);
    const doe = z - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    const m = mp + (mp < 10 ? 3 : -9);
    return toIso(yoe + era * 400 + (m <= 2 ? 1 : 0), m, d);
  }
  function addDays(iso, n) {
    const p = parts(iso);
    return p ? fromDays(toDays(p.y, p.m, p.d) + n) : '';
  }

  // A day with no year means the most recent such day on or before today.
  function resolveYear(today, m, d, year) {
    const t = parts(today);
    if (!t) return '';
    if (year != null) {
      let y = Number(year);
      if (y < 100) y += 2000;
      return toIso(y, m, d);
    }
    let iso = toIso(t.y, m, d);
    if (iso && iso > today) iso = toIso(t.y - 1, m, d);
    return iso;
  }

  function cleanText(value) {
    return typeof value === 'string' ? value.slice(0, MAX_TEXT).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ') : '';
  }

  function moneyNumber(raw) {
    const n = Number(String(raw).replace(/,/g, ''));
    return Number.isFinite(n) ? n : NaN;
  }

  function roundMoney(n) { return Math.round(n * 100) / 100; }

  function merchantKey(note) {
    return String(note || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/).filter(Boolean).slice(0, 2).join(' ');
  }

  function tidyNote(value) {
    return String(value || '')
      .replace(/\b\d{6,}\b/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s.,;:\-/]+|[\s.,;:\-/]+$/g, '')
      .slice(0, MAX_NOTE)
      .trim();
  }

  // ---- category ----------------------------------------------------------

  // Precompute what the user's own history says about each merchant, so
  // per-keystroke parsing stays cheap. Only note, type and category are read.
  function indexHistory(transactions) {
    const counts = new Map();
    (Array.isArray(transactions) ? transactions : []).forEach((t) => {
      if (!t || typeof t !== 'object') return;
      const key = merchantKey(t.note);
      if (!key || typeof t.category !== 'string' || !t.category) return;
      const type = t.type === 'income' ? 'income' : 'expense';
      const slot = type + '|' + key;
      const byCat = counts.get(slot) || new Map();
      byCat.set(t.category, (byCat.get(t.category) || 0) + 1);
      counts.set(slot, byCat);
    });
    const index = new Map();
    counts.forEach((byCat, slot) => {
      let best = null; let bestN = 0;
      byCat.forEach((n, cat) => { if (n > bestN) { best = cat; bestN = n; } });
      index.set(slot, best);
    });
    return index;
  }

  function keywordCategory(text) {
    const lower = ' ' + String(text || '').toLowerCase() + ' ';
    for (let i = 0; i < KEYWORDS.length; i += 1) {
      const [cat, words] = KEYWORDS[i];
      for (let j = 0; j < words.length; j += 1) {
        const w = words[j];
        const at = lower.indexOf(w);
        if (at < 0) continue;
        const before = lower.charAt(at - 1);
        if (!/[a-z0-9]/.test(before)) return cat;
      }
    }
    return '';
  }

  function categorize(note, type, ctx) {
    const c = ctx || {};
    const kind = type === 'income' ? 'income' : 'expense';
    if (Array.isArray(c.rules) && c.rules.length && window.VMCategoryRules) {
      try {
        const hit = window.VMCategoryRules.matchRule(note, kind, c.rules);
        if (hit && hit.category) return { category: hit.category, source: 'rule' };
      } catch (e) { /* invalid rules never block capture */ }
    }
    const index = c.historyIndex instanceof Map ? c.historyIndex : null;
    if (index) {
      const known = index.get(kind + '|' + merchantKey(note));
      if (known) return { category: known, source: 'history' };
    }
    const kw = keywordCategory(note);
    if (kw && (kw !== 'salary' || kind === 'income')) return { category: kw, source: 'keyword' };
    return { category: kind === 'income' ? 'salary' : 'other', source: 'default' };
  }

  // ---- accounts ----------------------------------------------------------

  function accountList(ctx) {
    return (ctx && Array.isArray(ctx.accounts) ? ctx.accounts : [])
      .filter((a) => a && typeof a.id === 'string' && a.id);
  }

  function fallbackAccount(ctx) {
    const list = accountList(ctx);
    if (ctx && ctx.lastAccountId && list.some((a) => a.id === ctx.lastAccountId)) return ctx.lastAccountId;
    return list.length ? list[0].id : '';
  }

  function accountByWord(word, ctx) {
    const w = word.toLowerCase();
    if (w.length < 3) return '';
    const hits = accountList(ctx).filter((a) => {
      const name = String(a.name || '').toLowerCase();
      return name.split(/[^a-z0-9]+/).some((part) => part && part.startsWith(w));
    });
    return hits.length === 1 ? hits[0].id : '';
  }

  function accountByLast4(last4, isCard, ctx) {
    const list = accountList(ctx);
    if (last4) {
      const short = last4.slice(-3);
      const hit = list.find((a) => String(a.name || '').includes(last4))
        || (last4.length === 3 ? null : list.find((a) => new RegExp('(^|\\D)\\d?' + short + '(\\D|$)').test(String(a.name || ''))));
      if (hit) return { id: hit.id, guessed: false };
    }
    if (isCard) {
      const cards = list.filter((a) => a.type === 'credit');
      if (cards.length === 1) return { id: cards[0].id, guessed: !last4 ? false : true };
    }
    return { id: fallbackAccount(ctx), guessed: true };
  }

  // ---- one typed line ----------------------------------------------------

  function takeDate(text, today) {
    let date = '';
    let rest = text;
    const rules = [
      [/\b(today)\b/i, () => today],
      [/\b(yesterday)\b/i, () => addDays(today, -1)],
      [/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/, (m) => toIso(+m[1], +m[2], +m[3])],
      [/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?\b/, (m) => resolveYear(today, +m[2], +m[1], m[3])],
      [new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*' + MONTH_RE + '\\b(?:\\s*(\\d{4}))?', 'i'),
        (m) => resolveYear(today, MONTHS[m[2].toLowerCase()], +m[1], m[3])],
      [new RegExp('\\b' + MONTH_RE + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:\\s*(\\d{4}))?', 'i'),
        (m) => resolveYear(today, MONTHS[m[1].toLowerCase()], +m[2], m[3])]
    ];
    for (let i = 0; i < rules.length; i += 1) {
      const m = rules[i][0].exec(rest);
      if (!m) continue;
      const iso = rules[i][1](m);
      if (iso) {
        date = iso;
        rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
        break;
      }
    }
    return { date, rest };
  }

  const AMOUNT_TOKEN = /^([+-])?(?:₹|rs\.?|inr)?([0-9][0-9,]*(?:\.[0-9]+)?)(k|l|lac|lakh|lakhs|cr|crore)?$/i;
  const MULT = { k: 1e3, l: 1e5, lac: 1e5, lakh: 1e5, lakhs: 1e5, cr: 1e7, crore: 1e7 };

  function parseLine(text, ctx) {
    const c = ctx || {};
    const today = canonicalDay(c.today);
    const raw = cleanText(text).replace(/\s+/g, ' ').trim().slice(0, 300);
    const empty = { ok: false, missing: ['amount'], draft: null };
    if (!raw || !today) return empty;

    let forced = '';
    let body = raw;
    if (/^\+/.test(body)) { forced = 'income'; body = body.slice(1); }
    else if (/^-(?=\s*[₹0-9rR])/.test(body)) { forced = 'expense'; body = body.slice(1); }

    // Currency words and "2 lakh" style suffixes are joined to their number.
    body = body.replace(/(₹|\brs\.?|\binr\b)\s*(?=[0-9])/gi, '')
      .replace(/([0-9])\s+(k|lakh|lakhs|lac|cr|crore)\b/gi, '$1$2');

    const dated = takeDate(body, today);
    const tokens = dated.rest.split(/\s+/).filter(Boolean);

    let amount = NaN;
    let accountId = '';
    const noteWords = [];
    tokens.forEach((token) => {
      if (!Number.isFinite(amount)) {
        const m = AMOUNT_TOKEN.exec(token);
        if (m) {
          const n = moneyNumber(m[2]) * (m[3] ? MULT[m[3].toLowerCase()] : 1);
          if (Number.isFinite(n) && n > 0 && n < MAX_AMOUNT) {
            amount = roundMoney(n);
            if (m[1] === '+') forced = 'income';
            return;
          }
        }
      }
      if (!accountId && /^[a-z][a-z0-9]{2,}$/i.test(token)) {
        const id = accountByWord(token, c);
        if (id && !keywordCategory(token) && !INCOME_WORDS.includes(token.toLowerCase())) {
          accountId = id;
          return;
        }
      }
      noteWords.push(token);
    });

    while (noteWords.length && FILLER.has(noteWords[0].toLowerCase())) noteWords.shift();
    while (noteWords.length && FILLER.has(noteWords[noteWords.length - 1].toLowerCase())) noteWords.pop();
    const note = tidyNote(noteWords.join(' '));
    const lowerNote = ' ' + note.toLowerCase() + ' ';
    const type = forced || (INCOME_WORDS.some((w) => new RegExp('\\b' + w + '\\b').test(lowerNote)) ? 'income' : 'expense');
    const cat = categorize(note, type, c);

    const draft = {
      type,
      amount: Number.isFinite(amount) ? amount : 0,
      category: cat.category,
      categorySource: cat.source,
      date: dated.date || today,
      accountId: accountId || fallbackAccount(c),
      accountGuessed: !accountId,
      note
    };
    const missing = [];
    if (!Number.isFinite(amount)) missing.push('amount');
    if (!draft.accountId) missing.push('account');
    return { ok: missing.length === 0, missing, draft };
  }

  // ---- pasted SMS --------------------------------------------------------

  const TXN_VERB = /\b(debited|credited|spent|sent|paid|withdrawn|deposited|received|debit|credit)\b/i;
  const CURRENCY_AMOUNT = /(?:₹|\brs\.?|\binr)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi;

  function splitMessages(text) {
    const chunks = cleanText(text).split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    chunks.forEach((chunk) => {
      const lines = chunk.split(/\n/).map((s) => s.trim()).filter(Boolean);
      let current = [];
      let currentHasTxn = false;
      lines.forEach((line) => {
        CURRENCY_AMOUNT.lastIndex = 0;
        const starts = TXN_VERB.test(line) && CURRENCY_AMOUNT.test(line);
        if (starts && currentHasTxn && current.length) {
          out.push(current.join('\n'));
          current = [];
          currentHasTxn = false;
        }
        current.push(line);
        if (starts) currentHasTxn = true;
      });
      if (current.length) out.push(current.join('\n'));
    });
    return out.slice(0, MAX_MESSAGES);
  }

  function smsAmount(msg) {
    CURRENCY_AMOUNT.lastIndex = 0;
    let m;
    while ((m = CURRENCY_AMOUNT.exec(msg))) {
      const before = msg.slice(Math.max(0, m.index - 16), m.index);
      if (/(bal|balance|lmt|limit|avl|available)[\s.:]*$/i.test(before)) continue;
      const n = moneyNumber(m[1]);
      if (Number.isFinite(n) && n > 0 && n < MAX_AMOUNT) return roundMoney(n);
    }
    const bare = /\b(?:debited|credited|spent|sent|paid|withdrawn|deposited)\s+(?:by|for|of|with)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\b/i.exec(msg);
    if (bare) {
      const n = moneyNumber(bare[1]);
      if (Number.isFinite(n) && n > 0 && n < MAX_AMOUNT) return roundMoney(n);
    }
    return NaN;
  }

  function smsDirection(lowerRaw) {
    // "Credit Card" / "Debit Card" name the instrument, not the direction.
    const lower = lowerRaw.replace(/\b(credit|debit)\s+card\b/g, 'card');
    const debit = /\b(debited|spent|sent|paid|withdrawn|debit|purchase|using|used|txn)\b/.exec(lower);
    const credit = /\b(credited|received|deposited|credit|refund)\b/.exec(lower);
    if (debit && credit) return debit.index <= credit.index ? 'expense' : 'income';
    if (debit) return 'expense';
    if (credit) return 'income';
    return '';
  }

  function smsDate(msg, today) {
    const tries = [
      [/\b(\d{4})-(\d{2})-(\d{2})/, (m) => toIso(+m[1], +m[2], +m[3])],
      [new RegExp('\\b(\\d{1,2})[-\\s/]?' + MONTH_RE + '[-\\s/,]?(\\d{2,4})?\\b', 'i'),
        (m) => resolveYear(today, MONTHS[m[2].toLowerCase()], +m[1], m[3])],
      [/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/, (m) => resolveYear(today, +m[2], +m[1], m[3])],
      [/\b(\d{1,2})[-/](\d{1,2})\b/, (m) => resolveYear(today, +m[2], +m[1], null)]
    ];
    for (let i = 0; i < tries.length; i += 1) {
      const m = tries[i][0].exec(msg);
      if (!m) continue;
      const iso = tries[i][1](m);
      if (iso) return { date: iso, found: true };
    }
    return { date: today, found: false };
  }

  function smsLast4(msg) {
    const masked = /(?:a\/c|\bac\b|\bacct|account|card)\.?(?:\s*no\.?)?\s*(?:ending(?:\s*with)?\s*)?[x*#.]+\s*(\d{3,4})\b/i.exec(msg);
    if (masked) return masked[1];
    const ending = /(?:a\/c|\bac\b|\bacct|account|card)[^.\n]{0,20}?ending\s*(?:with\s*)?(\d{4})\b/i.exec(msg);
    return ending ? ending[1] : '';
  }

  const STOP = '(?=\\s+(?:on|ref|refno|upi|avl|avbl|info|via|using|dated|at|from)\\b|[.,;:(\\n]|\\s+-|$)';
  const NAME = '([A-Za-z][A-Za-z0-9 &\'_-]{1,40}?)';

  function smsMerchant(msg, type) {
    const tries = [
      /\binfo[:-]\s*([A-Za-z][A-Za-z0-9 &._/-]{1,40}?)(?=[.,;]|\s+avl|\s+bal|$)/i,
      new RegExp('\\bat\\s+' + NAME + STOP, 'i'),
      /\bvpa\s+([a-z0-9._-]+)@/i,
      /\bto\s+([a-z0-9._-]+)@[a-z]+/i,
      /\bupi\/[a-z0-9]+\/\d+\/([A-Za-z0-9 &._-]{2,40})/i,
      /^to\s+(.+)$/im,
      /;\s*([A-Za-z][A-Za-z0-9 &._'-]{1,40}?)\s+credited\b/i,
      new RegExp('\\b(?:trf to|transfer to|to)\\s+' + NAME + STOP, 'i'),
      // Upper-case merchant after the date, e.g. "on 12-Dec-26 on NETFLIX".
      /\bon\s+([A-Z][A-Z0-9&._' -]{2,40}?)(?=[.,;]|\s+Avl|$)/
    ];
    if (type === 'income') {
      tries.unshift(new RegExp('\\b(?:by|from)\\s+(?:(?:neft|imps|rtgs|upi)\\s*(?:from\\s+)?)?' + NAME + STOP, 'i'));
    }
    for (let i = 0; i < tries.length; i += 1) {
      const re = tries[i].flags.indexOf('g') >= 0 ? tries[i] : new RegExp(tries[i].source, tries[i].flags + 'g');
      const all = Array.from(msg.matchAll(re));
      for (let j = 0; j < all.length; j += 1) {
        const name = tidyNote(all[j][1].replace(/[._-]+/g, ' '));
        if (!name || /^(your|you|a\/?c|ac|acct|account|card|beneficiary|the|rs|inr|date)\b/i.test(name)) continue;
        if (/^(hdfc|icici|sbi|axis|kotak|yes|idfc|indusind|pnb|bob|canara|paytm)\s*(bank)?\s*(a\/?c|ac|acct|card|balance|wallet)?$/i.test(name)) continue;
        if (!/[a-z]/i.test(name)) continue;
        return name;
      }
    }
    return '';
  }

  function parseSmsMessage(msg, index, ctx, today, fallbackDate) {
    const lower = msg.toLowerCase();
    if (/\botp\b|one[- ]time password|verification code|\bcode is\b/.test(lower)) {
      return { skip: { index, reason: 'otp' } };
    }
    if (/\b(will be|is due|due on|due date|requested|request(?:ed)? money|failed|declined|unsuccessful|is scheduled|reminder)\b/.test(lower)) {
      return { skip: { index, reason: 'pending' } };
    }
    const type = smsDirection(lower);
    const amount = smsAmount(msg);
    if (!type || !Number.isFinite(amount)) {
      return { skip: { index, reason: /\b(bal|balance)\b/.test(lower) ? 'balance' : 'no-transaction' } };
    }
    let when = smsDate(msg, today);
    // A backup file carries each message's received day; use it when the
    // text itself has no date.
    if (!when.found && fallbackDate && canonicalDay(fallbackDate)) when = { date: fallbackDate, found: true };
    const last4 = smsLast4(msg);
    const acct = accountByLast4(last4, /\bcard\b/.test(lower), ctx);
    const merchant = smsMerchant(msg, type);
    const note = merchant || (type === 'income' ? 'Bank credit' : 'Bank debit');
    const cat = categorize(merchant, type, ctx);
    return {
      draft: {
        type,
        amount,
        category: merchant ? cat.category : (type === 'income' ? 'other' : 'other'),
        categorySource: merchant ? cat.source : 'default',
        date: when.date,
        dateGuessed: !when.found,
        accountId: acct.id,
        accountGuessed: acct.guessed,
        last4: last4 ? last4.slice(-4) : '',
        note,
        message: index
      }
    };
  }

  function parseSms(text, ctx) {
    const c = ctx || {};
    const today = canonicalDay(c.today);
    const out = { drafts: [], skipped: [] };
    if (!today) return out;
    splitMessages(text).forEach((msg, i) => {
      const r = parseSmsMessage(msg, i + 1, c, today);
      if (r.draft) out.drafts.push(r.draft);
      else out.skipped.push(r.skip);
    });
    return out;
  }

  // Messages already split by the caller (for example from a phone's SMS
  // backup file), each with an optional received day. Results are capped;
  // skipped messages are reported as counts by reason only.
  const MAX_LIST = 5000;
  function parseMessages(list, ctx) {
    const c = ctx || {};
    const today = canonicalDay(c.today);
    const out = { drafts: [], skippedByReason: {}, considered: 0, truncated: false };
    if (!today || !Array.isArray(list)) return out;
    const items = list.slice(0, MAX_LIST);
    out.truncated = list.length > MAX_LIST;
    items.forEach((item, i) => {
      const text = cleanText(item && typeof item === 'object' ? item.text : item).slice(0, 2000);
      if (!text.trim()) return;
      out.considered += 1;
      const day = item && typeof item === 'object' ? canonicalDay(item.date) : '';
      const r = parseSmsMessage(text, i + 1, c, today, day && day <= today ? day : '');
      if (r.draft) out.drafts.push(r.draft);
      else out.skippedByReason[r.skip.reason] = (out.skippedByReason[r.skip.reason] || 0) + 1;
    });
    return out;
  }

  // ---- duplicates and repeats -------------------------------------------

  function dupKey(t) {
    const day = canonicalDay(String(t.date || '').slice(0, 10));
    return [t.accountId || '', t.type === 'income' ? 'income' : 'expense',
      roundMoney(Number(t.amount) || 0).toFixed(2), day].join('|');
  }

  function markDuplicates(drafts, transactions) {
    const seen = new Set((Array.isArray(transactions) ? transactions : [])
      .filter((t) => t && typeof t === 'object').map(dupKey));
    const batch = new Set();
    return (Array.isArray(drafts) ? drafts : []).map((d) => {
      const key = dupKey(d);
      const duplicate = seen.has(key) ? 'existing' : (batch.has(key) ? 'batch' : '');
      batch.add(key);
      return Object.assign({}, d, { duplicate });
    });
  }

  // The most frequent recent entries, for one-tap repeat. In memory only.
  function repeats(transactions, today, limit) {
    const t = canonicalDay(today);
    if (!t) return [];
    const since = addDays(t, -90);
    const groups = new Map();
    (Array.isArray(transactions) ? transactions : []).forEach((tx) => {
      if (!tx || typeof tx !== 'object') return;
      const day = canonicalDay(String(tx.date || '').slice(0, 10));
      if (!day || day < since || day > t) return;
      const note = tidyNote(tx.note);
      const key = merchantKey(note);
      if (!key || !(Number(tx.amount) > 0)) return;
      const type = tx.type === 'income' ? 'income' : 'expense';
      const slot = type + '|' + (tx.category || '') + '|' + key;
      const g = groups.get(slot) || { count: 0, last: '' };
      g.count += 1;
      if (day >= g.last) {
        g.last = day;
        g.item = { type, note, category: tx.category || 'other', amount: roundMoney(Number(tx.amount)), accountId: tx.accountId || '' };
      }
      groups.set(slot, g);
    });
    return Array.from(groups.values())
      .filter((g) => g.count >= 2)
      .sort((a, b) => (b.count - a.count) || (a.last < b.last ? 1 : -1))
      .slice(0, Math.max(0, Math.min(Number(limit) || 5, 10)))
      .map((g) => Object.assign({ count: g.count }, g.item));
  }

  window.VMQuickParse = Object.freeze({
    parseLine,
    parseSms,
    parseMessages,
    markDuplicates,
    repeats,
    indexHistory,
    categorize,
    addDays,
    splitMessages
  });
})();
