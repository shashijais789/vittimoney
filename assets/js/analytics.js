// analytics.js — consented, local-only anonymous insights.
// No event is written unless the user explicitly enables local insights.
// Nothing in this module makes a network request. Remote sync is a later,
// separately consented feature.

(function () {
  'use strict';

  const CONSENT_ID = 'consent';
  const CONSENT_VERSION = 'local-insights-v1';
  const SCHEMA_VERSION = 1;

  // Every field has a shape validator. Allowlisting keys alone is not enough:
  // a string in `incomeBand` must still be a band, never free text.
  const KEY_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
  const PERIOD_RE = /^\d{4}-\d{2}$/;
  const AGE_BAND_RE = /^\d{1,2}-\d{1,2}$|^\d{2}\+$/;
  // VMFinance.bandMoney only emits ranges ("₹50k-₹1L") or open-ended bands
  // ("₹2.5Cr+"), never a bare amount or an unsuffixed exact range such as
  // "₹123456-₹789012". Every endpoint must be a compact money token; ₹0 is
  // the only unsuffixed value it emits.
  const MONEY_TOKEN = '(?:₹0|₹\\d+(?:\\.\\d+)?(?:k|L|Cr))';
  const MONEY_BAND_RE = new RegExp(
    '^' + MONEY_TOKEN + '\\s*[-–—]\\s*' + MONEY_TOKEN + '(?:\\s*\\/\\s*month)?$' +
    '|^' + MONEY_TOKEN + '\\+(?:\\s*\\/\\s*month)?$'
  );
  // Only the calculator keys that really emit ages and horizons may use the
  // compact numeric bands; everywhere else that shape would be an exact value.
  const AGE_KEY_RE = /^age(?:Band)?$/;
  const HORIZON_KEY_RE = /^horizon(?:Band|Years)?$/;
  const HORIZON_BAND_RE = /^\d{1,3}\+$/;
  // bandPercent always includes '%'; a bare number is a count, not a rate.
  const PERCENT_BAND_RE = /^\d+(?:\.\d+)?-\d+(?:\.\d+)?%$|^\d+(?:\.\d+)?%\+?$/;
  const COUNT_BAND_RE = /^\d+(?:-\d+|\+)?$/;
  const RULESET_RE = /^[A-Za-z0-9_-]{1,32}$/;

  const ENUMS = {
    taxRegime: ['old', 'new', 'auto'],
    riskProfile: ['conservative', 'regular', 'aggressive'],
    cap: ['illustrative', 'none'],
    parseStatus: ['draft', 'parsed', 'failed', 'approved'],
    sourceKind: ['bank-csv', 'bank-pdf', 'nps', 'ppf', 'epf', 'salary', 'upi', 'unknown'],
    tool: ['fire-number', 'income-tax', 'sip-goal', 'home-loan', 'emi', 'budget', 'other']
  };

  const NESTED_KEYS = {
    expenseBands: ['housing', 'food', 'transport', 'utilities', 'health', 'education', 'entertainment', 'other'],
    bucketMixBands: ['emergency', 'taxSavings', 'debtRepayment', 'debtFunds', 'equity']
  };

  const FIELD_VALIDATORS = {
    periodMonth: (v) => typeof v === 'string' && PERIOD_RE.test(v),
    ageBand: (v) => typeof v === 'string' && AGE_BAND_RE.test(v),
    incomeBand: (v) => typeof v === 'string' && MONEY_BAND_RE.test(v),
    taxBand: (v) => typeof v === 'string' && MONEY_BAND_RE.test(v),
    savingsRateBand: (v) => typeof v === 'string' && PERCENT_BAND_RE.test(v),
    fireTargetBand: (v) => typeof v === 'string' && MONEY_BAND_RE.test(v),
    fireGapBand: (v) => typeof v === 'string' && MONEY_BAND_RE.test(v),
    rowCountBand: (v) => typeof v === 'string' && COUNT_BAND_RE.test(v),
    ruleset: (v) => typeof v === 'string' && RULESET_RE.test(v),
    tool: (v) => ENUMS.tool.includes(v),
    taxRegime: (v) => ENUMS.taxRegime.includes(v),
    riskProfile: (v) => ENUMS.riskProfile.includes(v),
    cap: (v) => ENUMS.cap.includes(v),
    parseStatus: (v) => ENUMS.parseStatus.includes(v),
    sourceKind: (v) => ENUMS.sourceKind.includes(v),
    expenseBands: (v) => isBandMap(v, NESTED_KEYS.expenseBands),
    bucketMixBands: (v) => isBandMap(v, NESTED_KEYS.bucketMixBands),
    inputBands: (v) => isBandMap(v, null),
    outputBands: (v) => isBandMap(v, null)
  };

  const ALLOWED_FIELDS = {
    finance_snapshot: [
      'periodMonth', 'ageBand', 'incomeBand', 'expenseBands', 'taxRegime',
      'taxBand', 'savingsRateBand', 'fireTargetBand', 'fireGapBand',
      'riskProfile', 'ruleset'
    ],
    calculator_run: [
      'periodMonth', 'tool', 'inputBands', 'outputBands', 'ruleset'
    ],
    import_event: [
      'periodMonth', 'sourceKind', 'rowCountBand', 'parseStatus'
    ],
    allocation_event: [
      'periodMonth', 'riskProfile', 'bucketMixBands', 'cap'
    ]
  };

  function isBandMap(value, allowedKeys) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    if (!keys.length || keys.length > 20) return false;
    for (const key of keys) {
      if (!KEY_RE.test(key)) return false;
      if (allowedKeys && !allowedKeys.includes(key)) return false;
      const child = value[key];
      // COUNT_BAND_RE is deliberately not accepted here: it would let any
      // number-shaped string through as a "band", including an exact amount.
      // Age and horizon bands are allowed only under their own keys so that
      // unsuffixed ranges such as "25-34" cannot pose as money elsewhere.
      const valid = typeof child === 'string' && (
        AGE_KEY_RE.test(key) ? AGE_BAND_RE.test(child)
          : HORIZON_KEY_RE.test(key) ? HORIZON_BAND_RE.test(child)
            : MONEY_BAND_RE.test(child) || PERCENT_BAND_RE.test(child)
      );
      if (!valid) return false;
    }
    return true;
  }

  const FORBIDDEN_KEYS = [
    'profileId', 'name', 'email', 'phone', 'address', 'aadhaar', 'pan',
    'passport', 'accountNumber', 'ifsc', 'upi', 'cardNumber', 'passphrase',
    'key', 'note', 'description', 'narration', 'fileName', 'file', 'raw',
    'text', 'ip', 'deviceId', 'userAgent', 'location', 'latitude', 'longitude',
    'exactDate', 'timestamp', 'createdAt', 'updatedAt'
  ];
  // Exact matches only: a substring test used to reject `riskProfile`
  // because "profile" contains "file".
  const FORBIDDEN_KEY_SET = new Set(FORBIDDEN_KEYS.map((k) => k.toLowerCase()));

  function randomId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    if (window.crypto && window.crypto.getRandomValues) {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' +
        hex.slice(16, 20) + '-' + hex.slice(20);
    }
    throw new Error('Analytics: Web Crypto API is unavailable; cannot generate a secure ID.');
  }

  function periodMonth(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}$/.test(value)) return value;
    const d = value instanceof Date ? value : new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function defaultConsent() {
    const now = new Date().toISOString();
    return {
      id: CONSENT_ID,
      version: CONSENT_VERSION,
      enabled: false,
      analyticsId: randomId(),
      previewAccepted: false,
      createdAt: now,
      updatedAt: now,
      remote: {
        enabled: false,
        version: null,
        enabledAt: null
      }
    };
  }

  function containsForbiddenKey(value) {
    if (!value || typeof value !== 'object') return false;
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEY_SET.has(key.toLowerCase())) return true;
      const nested = value[key];
      if (nested && typeof nested === 'object' && containsForbiddenKey(nested)) return true;
    }
    return false;
  }

  function sanitize(type, raw) {
    const allowed = ALLOWED_FIELDS[type];
    if (!allowed) throw new Error('Unknown analytics event type: ' + type);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (containsForbiddenKey(raw)) return null;

    const payload = {};
    for (const key of allowed) {
      const value = raw[key];
      if (value === undefined || value === null) continue;
      const validate = FIELD_VALIDATORS[key];
      if (!validate || !validate(value)) return null;
      payload[key] = value;
    }
    payload.periodMonth = PERIOD_RE.test(raw.periodMonth || '')
      ? raw.periodMonth
      : periodMonth();
    return payload;
  }

  const Analytics = {
    _consent: null,

    async init() {
      await Store.open();
      let consent = await Store.get('analyticsConsent', CONSENT_ID);
      if (!consent) {
        consent = defaultConsent();
        await Store.put('analyticsConsent', consent);
      }
      if (!consent.remote) {
        consent.remote = defaultConsent().remote;
        await Store.put('analyticsConsent', consent);
      }
      this._consent = consent;
      return consent;
    },

    async getConsent() {
      if (!this._consent) await this.init();
      return this._consent;
    },

    async setLocalConsent(enabled, version) {
      const consent = await this.getConsent();
      consent.enabled = !!enabled;
      consent.version = version || CONSENT_VERSION;
      consent.previewAccepted = !!enabled;
      consent.updatedAt = new Date().toISOString();
      await Store.put('analyticsConsent', consent);
      this._consent = consent;
      return consent;
    },

    async capture(type, raw) {
      const consent = await this.getConsent();
      if (!consent.enabled) return null;

      let payload;
      try {
        payload = sanitize(type, raw);
      } catch (e) {
        console.warn('Analytics event rejected:', e.message);
        return null;
      }
      if (!payload) {
        console.warn('Analytics event rejected: forbidden or missing fields.');
        return null;
      }

      const event = {
        id: randomId(),
        type,
        schemaVersion: SCHEMA_VERSION,
        consentVersion: consent.version,
        periodMonth: payload.periodMonth,
        payload,
        syncedAt: null
      };
      await Store.put('analyticsEvents', event);
      return event;
    },

    async listEvents() {
      await Store.open();
      const events = await Store.getAll('analyticsEvents');
      return events.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    },

    async clear() {
      await Store.open();
      let events = await Store.getAll('analyticsEvents');
      for (const event of events) await Store.delete('analyticsEvents', event.id);
      const consent = await this.getConsent();
      consent.analyticsId = randomId();
      consent.enabled = false;
      consent.previewAccepted = false;
      consent.updatedAt = new Date().toISOString();
      await Store.put('analyticsConsent', consent);
      this._consent = consent;
      return { deleted: events.length, consent };
    },

    async withdraw() {
      return this.clear();
    },

    preview() {
      return {
        version: CONSENT_VERSION,
        storedLocallyOnly: true,
        remoteEnabled: false,
        collected: [
          {
            field: 'periodMonth',
            example: periodMonth(),
            note: 'Month only, never an exact date'
          },
          {
            field: 'ageBand',
            example: '25-34',
            note: 'Age range, never date of birth'
          },
          {
            field: 'incomeBand',
            example: '₹50k-₹1L / month',
            note: 'Range, never exact income'
          },
          {
            field: 'expenseBands',
            example: { housing: '₹10k-₹25k', food: '₹5k-₹10k' },
            note: 'Category ranges, never transaction descriptions'
          },
          {
            field: 'taxRegime',
            example: 'new',
            note: 'old / new / auto'
          },
          {
            field: 'savingsRateBand',
            example: '20-30%',
            note: 'Range, never exact amounts'
          },
          {
            field: 'tool',
            example: 'sip-goal',
            note: 'Which calculator was used'
          },
          {
            field: 'sourceKind',
            example: 'bank-csv',
            note: 'Import type, never file name or content'
          }
        ],
        neverCollected: [
          'name, email, phone or address',
          'Aadhaar, PAN, passport or other government ID',
          'account numbers, IFSC, UPI IDs or card numbers',
          'passphrase or encryption keys',
          'transaction descriptions, merchant names or notes',
          'file names or raw PDF/CSV content',
          'exact amounts or exact dates',
          'IP address, device ID, location or advertising ID'
        ]
      };
    },

    _sanitize(type, raw) {
      return sanitize(type, raw);
    }
  };

  window.Analytics = Analytics;
})();
