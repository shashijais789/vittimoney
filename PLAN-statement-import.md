# PLAN — Optional statement import for VittiMoney (PLAN ONLY)

> **Status: PLAN ONLY. No source files were changed.** This document is the only file created.
> Prepared 2026-11-24 against the current repository state.

---

## 0. Evidence base and reality check

I verified the constraints against the code rather than relying only on `AGENTS.md`:

| Constraint | Evidence in repo |
|---|---|
| Static multi-page site, no build step / frameworks / `package.json` | `AGENTS.md:4`, `AGENTS.md:26-33`; repo has only HTML/CSS/JS; no `package.json`. |
| Strict CSP, no inline scripts | `dashboard/index.html:5` (`script-src 'self'`, `connect-src 'self'`, `worker-src 'self'`); all scripts are external (`dashboard/index.html:697-717`). Test harnesses use the same CSP (`tests/overview.test.html:5`). |
| Local-first, encrypted records | `crypto.js` (versioned PBKDF2-HMAC-SHA256: 600k new / 100k legacy → AES-GCM 256); `auth.js` uses `sessionStorage` (`vm_session`); `data-provider.js` encrypts to `{id, profileId, iv, ct}`. |
| Only `id` / `profileId` queryable | `store.js:28-41` creates a `profileId` index; the extra `accountId`/`date`/`category`/`type` indexes are deliberately empty because values are encrypted. `data-provider.js:143-153,221-229` decrypt then filter in memory. |
| UI only calls `DataProvider.*` | `dashboard.js:170-172,356,455`, `dashboard-records.js:152-153,371,413`, `dashboard-holdings.js:128,229`; `app.js:51` installs `LocalProvider`. |
| Pencil icons use shared `VMModal` | `modal.js:92-149` (focus trap, `role=dialog`, `aria-modal`, restore focus); call sites in `dashboard.js:122-150`, `dashboard-records.js:123-149`, `dashboard-holdings.js:113-125`, `dashboard-budget.js:138-150`, `dashboard-plan.js:337-342`. |
| Dashboard sections | `dashboard/index.html:55-660`: overview, plan/snapshot, cashflow, budget, insights, accounts, transactions, goals, loans, holdings, saved runs, data actions. Modules: `dashboard-overview.js`, `dashboard-budget.js`, `dashboard-insights.js`, `dashboard-records.js`, `dashboard-holdings.js`, `dashboard-plan.js`, `dashboard.js`, `dashboard-nav.js`. |
| Existing analytics/consent | `analytics.js:23-74` already defines `import_event` with `sourceKind`, `rowCountBand`, `parseStatus`; `analytics.js:92-101` forbids `fileName`, `raw`, `note`, `accountNumber`, etc. `tests/analytics.test.js:52-69` tests rejection of `fileName`. |
| Hidden preparation for this feature | `store.js:9` already has a `documents` store; `data-provider.js:60-64,255-267` already has `listDocuments/saveDocument/approveDocument/deleteDocument`; `analytics.js:28` already has `bank-csv`, `bank-pdf`, `nps`, `ppf`, `epf`, `salary`, `upi`, `unknown` source kinds and `draft/parsed/failed/approved` parse statuses. None of these document APIs are called by UI yet. |
| Cache busting | `sw.js:8` `CACHE_NAME = 'vittimoney-v32'`; `sw.js:9-84` precaches `?v=32` URLs; `dashboard/index.html:13-14,699-716` uses `?v=32` on some assets. |
| Discrepancies to resolve in favour of code | `AGENTS.md:17` says DB v1 and six stores; actual `store.js:6-12` is `DB_VERSION = 2` with 15 stores. `auth.js:3-4` comment says localStorage; code uses `sessionStorage`. Both are already handled by the plan below. |

**Conclusion:** the repository has been pre-wired for an import feature (`documents` store, `import_event` analytics enum), so the MVP can avoid an IndexedDB schema bump entirely.

---

## 1. Product scope

### 1.1 Statement types supported (exact MVP scope)

Only **five** statement families are in scope. Each has a narrow, named "standard layout" definition; anything else is rejected.

1. **Bank account statement — savings/current** (CSV in MVP; text-based PDF in Phase 2)
2. **Credit card statement** (CSV in MVP; text-based PDF in Phase 2)
3. **Home loan statement / amortisation-cum-transaction statement** (CSV in MVP; text-based PDF in Phase 2)
4. **PPF statement / passbook summary** (CSV in MVP; text-based PDF in Phase 2)
5. **EPF statement / passbook summary** (CSV in MVP; text-based PDF in Phase 2)

**Explicitly out of scope for MVP:** NPS, mutual-fund/demat statements, salary slips, UPI app exports, image/photo statements, scanned/image-only PDFs, password-protected PDFs, XLS/XLSX, locale-formats with ambiguous `MM/DD/YYYY` dates, and bank-specific layouts that do not match the registered header signatures. The analytics enum includes `nps`, `salary` and `upi`, but the UI will not offer them in Phase 1.

### 1.2 Conservative parsing rule (non-negotiable)

- **Only known-standard layouts are parsed.** A layout is "known" only if its required header signature and metadata markers match a registered template exactly (see §3.3).
- **Unknown, partial or low-confidence formats are rejected with a clear message and zero writes.** No partial "best effort" rows are written.
- A rejected file leaves IndexedDB untouched. The only permissible side effect is a consented, metadata-only local `import_event` with `parseStatus: 'failed'` (never file name, content, amounts or dates).
- Even for accepted files, **nothing is written until the user explicitly confirms** the preview (§4).

### 1.3 Fields extracted and where they land

Target record shapes are taken from existing UI code, not invented: accounts `dashboard.js:351`, transactions `dashboard.js:448`, loans `dashboard-records.js:404-408`, holdings `dashboard-holdings.js:619-660`, snapshot inputs `dashboard-plan.js:359-364`, budget categories `dashboard-budget.js:9-17`.

| Statement | Fields extracted | Dashboard target | Write behaviour |
|---|---|---|---|
| **Bank savings/current** | Statement period; bank name; masked account last4; closing balance; each row: ISO date, debit/credit, amount, redacted narration (≤80 chars), optional redacted reference | `accounts` (name e.g. `HDFC Savings ••1234`, `type:'bank'`, `balance`); `transactions` (`type:'income'|'expense'`, `amount`, `accountId`, `date`, `category`, `note`, `reference`) | Rows are auto-categorised by a deterministic keyword allowlist into the existing 8 categories (`food`, `transport`, `shopping`, `bills`, `health`, `entertainment`, `salary`, `other`) and remain editable. Closing balance updates the account **only if the user ticks "Update balance from statement"**. Per-row balances are used for consistency checks only, never written. |
| **Credit card** | Issuer; masked card last4; statement date; payment due date; total due; minimum due; rows: date, redacted merchant description, amount, debit/credit or CR/DR marker | `accounts` (`type:'credit'`, `balance: -totalDue` so `dashboard.js:37,187-191` counts it as a liability); `transactions` (expenses; refunds as `income`) | Same no-auto-balance rule: balance update is opt-in. Due dates/minimum due are shown in the preview summary and stored only in the encrypted batch record, not as reminders. |
| **Home loan** | Lender; masked loan ref; outstanding principal; annual rate; EMI; months/tenure remaining; start date; statement month; principal and interest components | `loans` record exactly matching `dashboard-records.js:404-408`: `{name, loanType:'home', principal, annualRate, monthsRemaining, monthlyEmi, startDate, kind:'loan'}` | **Summary-only**: upsert one loan by lender + masked ref. EMI/principal components stay in the batch record; they are **not** posted as transactions, which would double-count the loan. If `monthsRemaining` cannot be derived from tenure or EMI+rate+principal, the file is rejected with "Cannot determine months remaining". |
| **PPF** | Masked folio; FY; opening balance; contributions; interest credited; closing balance; maturity year | `holdings` record matching `dashboard-holdings.js:619-660`: `{name:'PPF ••1234', type:'ppf', invested, currentValue: closing, note:'FY 2025-26; interest …'}` | `invested = closing − interest credited` when interest is present, otherwise `opening + contributions` (both reviewable). Upsert by masked folio. No transactions are created. `type:'ppf'` is a tax saver per `dashboard-holdings.js:21`, so plan allocation (`dashboard-plan.js:195-199`) picks it up. |
| **EPF** | Masked UAN/member id; employer label; FY; employee share; employer share; interest; opening and closing balance | `holdings` record with `type:'epf'` (tax saver), `invested = opening + employee + employer share` (or `closing − interest`), `currentValue = closing`, redacted note | Upsert by employer + masked member id. **Raw UAN/Aadhaar/PAN never stored**, not even encrypted: redaction must be verified or the file is rejected. |

### 1.4 Mapping to the rest of the dashboard

- **Accounts / transactions:** direct writes via `DataProvider.saveAccount` / `saveTransaction` using the existing shapes. Because the manual transaction form in `dashboard.js:448-465` adjusts balances via `adjustBalance`, the import path must **not** call `adjustBalance`; statement rows already reflect their own balances. The only balance change is the explicit opt-in closing-balance update above.
- **Budget:** **no direct write**. Budget limits are user-set (`dashboard-budget.js:138-150`); imported expense transactions automatically change "Spent" because `dashboard-budget.js:152-155` reads `DataProvider.listTransactions()`, and `dashboard.js:177` / the import flow dispatch `vm:transactions-changed`.
- **Insights:** derived from the same transactions (`dashboard-insights.js:184-186`); refresh on `vm:transactions-changed` (`dashboard-insights.js:231`).
- **Holdings/goals:** PPF/EPF go to `holdings` (not `goals`). `goals` are user targets with a required target date (`dashboard-records.js:356-360`); statements do not contain those, so no goal writes in MVP.
- **Net-worth history:** never written directly. `dashboard-overview.js:213-233` recomputes the current month from accounts/holdings/loans and calls `saveNetWorthSnapshot` on refresh. The import flow dispatches `vm:transactions-changed`, `vm:holdings-changed` and `vm:records-changed` so this happens automatically. No backfilling of past months from statement closing balances (avoids look-ahead and inconsistent history).
- **Plan snapshot:** never auto-written. `VMPlan.saveBaseline` needs income, period, **DOB** and expenses (`dashboard-plan.js:359-364`, `dashboard/index.html:116-145`); DOB is not in any supported statement. The preview may show a *suggestion* ("3 bank statements indicate ≈₹X/mo income") but applying it requires the user to edit the Money snapshot manually via the existing pencil modal. No silent overwrites.

---

## 2. Privacy and security

### 2.1 Client-side only

- Parsing runs entirely in the page from `File.text()` / `File.arrayBuffer()`. **No `fetch`, `XMLHttpRequest`, `sendBeacon`, WebSocket or `<img>` ping in any statement module.** `connect-src 'self'` stays unchanged; no CSP relaxation is proposed for MVP.
- The vendored PDF worker (Phase 2) is same-origin and loaded via `worker-src 'self'`; it receives bytes in memory, never uploads them.
- No cloud/Supabase work. Nothing new is sent to `Analytics` except the existing sanitised `import_event` metadata, and only when local insights are opted in.

### 2.2 Encryption at rest via existing pattern

- Every batch/normalised record goes through `DataProvider` → `LocalProvider._saveIn` / `_encrypt` (`data-provider.js:100-104,211-219`), producing `{id, profileId, iv, ct}` in IndexedDB.
- Values that need filtering later (`batchId`, `status`, `kind`, `statementType`) live **inside the ciphertext**; only `id` and `profileId` are indexable. Filtering uses `_listFrom('documents', filter)` (`data-provider.js:221-229`), which decrypts then matches exactly. This is the same pattern already used for snapshots (`kind:'networth'` at `data-provider.js:273-281`).
- No key material is written into batch records. Current key comes from the unlocked `Auth` session (`auth.js:75-84`), gated by `AppReady === true` (`app.js:44-160`; each dashboard module already checks this).

### 2.3 Passphrase/session gating

- The import buttons live on the protected dashboard (`data-requires-auth="true"`, `dashboard/index.html:2`; gate at `app.js:149-156`). A locked tab or a new tab redirects to login and cannot parse or read imports.
- No second passphrase prompt is needed for MVP because the session key is required to write. A future "keep original file" option (explicitly not in MVP) **must** re-prompt for the passphrase and derive a separate key rather than reusing the session key.

### 2.4 Plaintext lifetime and redaction

- Parsed text/rows exist only as local variables inside `statement-import.js` modal state. No globals with raw text, no hidden inputs holding the file, no `sessionStorage`/`localStorage`, no `console.log` of rows, no object URLs for statement files.
- `VMModal.close` / `onClose` calls `resetImport()` which drops all row references; the PDF worker is terminated after extraction (Phase 2).
- **Raw file bytes and file names are never stored.** The encrypted batch record stores a SHA-256 `fileHash` (computed in memory, used only to detect re-upload) plus redacted, normalised rows and a short summary.
- Redaction rules before any record is built: replace account/card/UAN numbers with last4 + `••`; mask PAN/Aadhaar/IFSC/UPI patterns; truncate narration to 80 chars and replace digit runs ≥6 with `••`; drop signature blocks and email/phone patterns. If redaction cannot be verified for a file, reject it. These rules align with `privacy.html:60` and `login/index.html:71`, which promise no file names/raw statements.
- Export caveat: `DataProvider.exportAll()` returns **decrypted JSON** (`data-provider.js:297-319`), so an exported backup will contain statement-derived rows in plaintext. `privacy.html:69-73` should be updated to say this explicitly; this is a user-controlled download, not a network transfer.

### 2.5 Confirmation and analytics

- Two explicit gates: (1) parse → preview, no writes; (2) "Save N reviewed rows" → commit. A failed or cancelled parse produces no IDB record.
- Analytics calls, if consent is enabled, are limited to `Analytics.capture('import_event', { periodMonth, sourceKind, rowCountBand, parseStatus })` using the existing allowlist (`analytics.js:59-74`). `fileName` is already rejected by `tests/analytics.test.js:68-69`. No statement content, exact amount, exact date or description ever enters analytics.

---

## 3. Format strategy

### 3.1 Zero-dependency vs vendored

| Input | Zero-dependency approach? | MVP decision |
|---|---|---|
| CSV / TSV / plain text exported by a bank | **Yes.** A ~150-line RFC4180-lite parser (quoted fields, `""` escaping, comma/tab/semicolon sniff, UTF-8 only) is enough. | **Ship in MVP.** |
| Text-based PDF | **No, not reliably.** PDFs commonly use FlateDecode + font mappings; hand-rolling a PDF lexer/decompressor would be fragile and unsafe. `DecompressionStream('deflate')` exists but still leaves content streams, CMaps and text ordering unsolved. | **Phase 2:** vendor a pinned **pdf.js** build under `assets/vendor/pdfjs/` (same-origin, Apache-2.0, include `LICENSE.txt`). Prefer the legacy UMD `pdf.min.js` + `pdf.worker.min.js` so a plain external `<script>` works with `script-src 'self'`; if the pinned version only ships ESM, use a module script with same-origin `src` (still no inline scripts). Lazy-inject on PDF selection. Set `GlobalWorkerOptions.workerSrc` to the relative, versioned worker URL. Never use a CDN. |
| Image / scanned PDF, photos | OCR requires Tesseract.js + WASM + language data. Current CSP has neither `wasm-unsafe-eval` nor blob workers; adding them would weaken the strict CSP, and the payload is large. | **Out of scope.** Detect and reject with "Scanned or image-only statement — OCR is not available in this browser app. Please export CSV or a text-based PDF." |
| XLS/XLSX | Needs a ZIP + XML parser. | **Out of scope.** Reject with a clear message. |

### 3.2 File handling limits

- Accept `.csv,.txt,.pdf`; reject others by extension and MIME sniff.
- Max 10 MB and 5,000 rows per batch; larger files are rejected before parsing to bound memory and decrypt/filter cost.
- UTF-8 decode with fatal flag for CSV; reject unknown encodings rather than guessing.
- PDF: cap at 20 pages and require a text layer of at least 200 characters/page average; otherwise treat as image-only.

### 3.3 "Standard structure" detection

`window.VMStatementParsers.detectType(name, textOrPages)` is a hard gate, not a heuristic guess.

**Required header signatures (case-insensitive, exact token sets):**

- Bank CSV: a `date` column **and** a description column (`description|narration|particulars|transaction details`) **and** money columns (`debit|credit|withdrawal|deposit|amount`) **and** a `balance` column.
- Credit card CSV: `date` + `description|merchant` + `amount|debit|credit`, plus a metadata line containing `card` / `XXXX1234` style mask or `statement date`.
- Home loan CSV: `date|emi date` + `principal` + `interest` + `outstanding|balance`, plus a `rate|ROI` token.
- PPF CSV: `financial year|fy` + `opening balance` + `contribution|deposit` + `interest` + `closing balance`.
- EPF CSV: `financial year|fy|year` + `employee` + `employer` + `interest` + `closing balance`.

For PDF, the same header tokens must appear verbatim in the extracted text of page 1 or 2, together with a statement marker (`STATEMENT OF ACCOUNT`, `ACCOUNT STATEMENT`, `TRANSACTION SUMMARY`, `PASSBOOK`) and a masked identifier matching `X{2,4}[\s-]?\d{3,4}` or `••••\d{4}`.

**Deterministic field regexes (no free-form NLP):**

- Dates: `DD/MM/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`; `MM/DD/YYYY` only if the file explicitly declares a US locale header. Ambiguous dates are rejected.
- Money: `₹?\s?-?\d[\d,]*\.\d{2}\s?(CR|DR|Cr|Dr)?`; currencies other than INR require the user to pick the matching symbol in the preview and are flagged as low confidence.
- References: `[A-Z0-9]{2,12}`; anything longer or containing personal identifiers is redacted.
- Balance continuity: for bank rows, sort ascending and check `prevBalance ± amount ≈ nextBalance` within ₹0.01 for ≥90% of adjacent rows.

**Confidence score (0–100):**

| Component | Weight |
|---|---|
| Exact header signature match | 35 |
| Required metadata (period + masked id) present | 15 |
| Row parse success rate | 25 |
| Date/money/balance continuity | 15 |
| Filename hint (in-memory only; never stored) | 10 |

- `≥85`: "Standard layout recognised" — preview rows preselected.
- `60–84`: "Review required" — preview opens with rows selected but a prominent warning; every field remains editable.
- `<60` **or any missing hard gate**: rejected, message names the missing tokens, zero writes.
- Manual preview/confirm is required for **all** scores; confidence only changes warnings and default selection.

### 3.4 Duplicate detection

- `fileHash` + `statementType` + `periodMonth` → "You already imported this statement" warning before preview.
- Transaction key: `accountId + date + round(amount,2) + reference`. If reference is absent, use a hash of the redacted narration's first 40 chars and mark confidence lower.
- Loan/holding key: normalised `name + masked id`. Upsert rather than duplicate; the existing record's `id` is preserved.
- Duplicates are flagged in the review table with checkboxes defaulting **off**; the user can still force-include them.
- All comparisons happen in memory after `DataProvider.listTransactions()` / `listLoans()` / `listHoldings()`; no new IDB index is needed.

---

## 4. UX design

### 4.1 Optional per-section affordances

Add a small secondary button next to the existing pencil in these section header rows of `dashboard/index.html`:

- Accounts — after `#addAccountPencil` (line ~356)
- Transactions — after `#addTxPencil` (line ~398)
- Loans — after `#addLoanPencil` (line ~513)
- Investments — after `#addHoldingPencil` (line ~586)

Use `.outline`/`.pencil-btn`-style small buttons with visible text "Import statement" on wide screens and an icon + `aria-label="Import statement into accounts"` on narrow screens (same pattern as `.pencil-label` hiding at `base.css:603-606`). Opening a section preselects the matching default type (bank / bank / home loan / PPF or EPF). Manual "+ Add …" buttons remain unchanged and primary; import is never required and never blocks manual entry.

### 4.2 Shared import modal

Follow the established `VMModal` pattern (`modal.js:92-123`): a single hidden `<div id="importForm">` in `dashboard/index.html` is moved into the dialog by `VMModal.open({ element, title, focus, onClose: resetImport })`. Do not nest modals; `VMModal.open` already closes the previous one silently.

Steps, presented as `<fieldset>`/`<legend>` sections inside that one form:

1. **Choose statement type** — `<select id="statementType">` with exactly the five supported options. Brief plain-language note: "Only standard layouts are supported; unknown formats are rejected before anything is saved."
2. **Choose file** — `<input type="file" id="statementFile" accept=".csv,.txt,.pdf">`; parse on `change`; show `role="status"` progress; show `role="alert"` errors.
3. **Preview** — summary (bank, last4, period, row count, confidence, warnings) plus an accessible `<table>` with `<caption>` and `<th scope="col">`: include/exclude checkbox, date, description, type, amount, account/target, category, status (new/duplicate/needs review). Invalid fields get visible text, not just colour.
4. **Edit / confirm** — inline edits for type, amount, date, category, target account and balance-update checkbox. Footer: "Save N reviewed rows", "Cancel", and "Undo last import" (enabled when a batch exists in this session).
5. **Result** — `aria-live` status with counts written/skipped/duplicates and an "Undo this import" button.

Accessibility requirements: focus moves to the type select (`focus: '#statementType'`); Escape and backdrop close via existing `modal.js`; focus returns to the triggering button; every icon-only control has `aria-label`; tables have captions and scoped headers; contrast uses `var(--text-muted)` / `var(--negative)` / `var(--positive)` tokens; no hardcoded hex.

### 4.3 Undo / rollback

- On commit, the batch record stores `writtenIds` grouped by store and `balanceBefore: [{accountId, balance}]` (all encrypted inside the batch record).
- `rollbackImportBatch(batchId)` deletes only records whose `batchId` matches, restores each account's `balance` from `balanceBefore` via `DataProvider.saveAccount`, then marks the batch `status:'rolled-back'` rather than deleting the audit record.
- Guard: if any imported record's `updatedAt` changed after import (user edited it), block rollback with "This import was edited since it was saved" unless the user explicitly confirms a manual cleanup.
- Partial write failure: the provider tracks ids written so far and rolls them back before surfacing the error (best effort; no IDB transactions across stores).
- After commit or rollback, dispatch `vm:transactions-changed`, `vm:records-changed`, `vm:holdings-changed` so all sections refresh through their existing listeners (`dashboard.js`, `dashboard-budget.js:261`, `dashboard-insights.js:231`, `dashboard-overview.js:273-275`, `dashboard-plan.js:382`).

---

## 5. Data model additions

### 5.1 MVP: no schema bump

Reuse the already-present `documents` store (`store.js:9`, index on `profileId` at `store.js:28-30`) and the existing facade methods (`data-provider.js:60-64`). Keep `DB_VERSION = 2`. No change to `store.js` or `auth.js` is required; `auth.deleteProfile` already deletes `documents` (`auth.js:106-110`), and `exportAll`/`importAll` already include them (`data-provider.js:302-347`).

Encrypted `documents` payload for a statement batch:

```js
{
  kind: 'statement-import',          // required by existing importAll validator
  batchId: '<crypto.randomUUID()>',
  status: 'approved' | 'rolled-back', // 'draft' stays in memory only, never written
  statementType: 'bank-csv' | 'credit-card-csv' | 'home-loan-csv' | 'ppf-csv' | 'epf-csv',
  sourceKind: 'bank-csv' | 'bank-pdf' | 'ppf' | 'epf' | 'unknown', // matches analytics enum
  fileHash: '<sha-256 hex>',         // no file name, no raw bytes
  periodMonth: 'YYYY-MM',
  confidence: 87,
  summary: { bank: 'HDFC', maskedId: '••1234', closingBalance: 123456.78 },
  rows: [ /* redacted, normalised rows only */ ],
  targets: [ /* {store, recordId, action} */ ],
  writtenIds: { transactions: ['…'], accounts: ['…'] },
  balanceBefore: [{ accountId, balance }],
  createdAt, updatedAt                 // supplied by _saveIn
}
```

Note: `importAll` validation only checks `x && x.kind` for documents (`data-provider.js:345`), so this payload is compatible without changing that code.

### 5.2 Fields added to existing records (inside ciphertext, no migration)

- `batchId` — provenance and rollback.
- `sourceKind` — `bank-csv`, `bank-pdf`, `ppf`, `epf`, etc. (same enum as analytics).
- `statementKey` — masked identifier, e.g. `bank:HDFC:1234`, used to upsert accounts/loans/holdings. Never a full account number.
- `reference` (transactions only) — redacted reference used for duplicate detection.

These are ordinary properties of already-encrypted JSON records; `_encrypt` still returns only `{id, profileId, iv, ct}` (`data-provider.js:100-104`). **Only `id` and `profileId` are queryable**; `batchId`, `status` and `statementType` filters are post-decrypt exact matches in `_listFrom`.

### 5.3 When an `imports` store would be justified

Add a dedicated `imports` store **later**, only if batch metadata and raw normalised rows need separate retention/cleanup from generic documents. That requires:

1. `store.js:6` → `DB_VERSION = 3`; add `'imports'` to `STORES` (`store.js:7-12`) with the standard `profileId` index (`store.js:28-30`).
2. Add `'imports'` to `auth.js:106-110` profile deletion list.
3. Add it to `exportAll` arrays and `importAll` `arrayKeys`/`savers` (`data-provider.js:297-348`).
4. Migrate existing `documents` entries with `kind:'statement-import'` into `imports` during `onupgradeneeded` (or on first `Store.open`) and keep the old records until verified.
5. Bump `sw.js` cache version and all query strings.

This is deliberately deferred: it adds a version bump and migration risk with no MVP benefit.

---

## 6. Implementation file list and responsibilities

### New files

| File | Responsibility (function level) |
|---|---|
| `assets/js/statement-parsers.js` | Pure, DOM-free. `SUPPORTED` registry; `parseCsv(text)` (quoted fields, delimiter sniff); `detectType(name, textOrPages)`; `parseBankCsv`, `parseCreditCardCsv`, `parseHomeLoanCsv`, `parsePpfCsv`, `parseEpfCsv`; `normaliseRow`, `redact`, `toIsoDate`, `parseMoney`, `fingerprint`; `scoreConfidence`; `buildSummary`; `validateBatch`. Expose `window.VMStatementParsers` for tests. No DataProvider, no network. |
| `assets/js/statement-pdf.js` | `loadPdfJs()` — lazy-inject same-origin versioned `<script src>` (no inline script); `setWorker()`; `extractText(file)` with page/char caps and password/image-only error mapping; `terminate()`. Expose `window.VMStatementPdf`. Only loaded/used in Phase 2. |
| `assets/js/statement-import.js` | UI controller. `openFor(section)`, `onTypeChange`, `onFileChange`, `renderPreview`, `applyRowEdits`, `buildTargets(parsed)`, `findDuplicates`, `commit`, `rollback`, `resetImport`, `notifySections()`. All storage through `DataProvider.*`; expose `window.VMStatementImport` for integration QA. Gate on `await AppReady === true`. |
| `assets/vendor/pdfjs/pdf.min.js`, `assets/vendor/pdfjs/pdf.worker.min.js`, `assets/vendor/pdfjs/LICENSE.txt` | Phase 2 only. Pinned Apache-2.0 pdf.js build, self-hosted, no CDN. Verify CSP compatibility in a real browser before release. |
| `tests/statement-import.test.html` | Same CSP + `?v=33` external scripts as `tests/overview.test.html`; loads `statement-parsers.js` and the test JS; `#summary`, `#results` harness. |
| `tests/statement-import.test.js` | `check`/`eq`/`near` helpers in the style of `tests/overview.test.js:1-19`; async `check` style from `tests/records.test.js:1-10`. Cases listed in §6.3. |
| `tests/fixtures/*.csv` (optional, small) | Known-standard and unknown-format CSV samples used via same-origin `fetch` in the test harness (`connect-src 'self'` allows this; these are test fixtures, not statement import code). |

### Modified files

| File | Change |
|---|---|
| `dashboard/index.html` | Add four "Import statement" buttons in the section rows listed in §4.1; add hidden `#importForm` with the five fieldsets, preview table and status/error nodes; add `<script src="../assets/js/statement-parsers.js?v=33">`, `statement-pdf.js?v=33` (Phase 2) and `statement-import.js?v=33` before `dashboard.js` / after `app.js`; bump `?v=32` → `?v=33` on all asset URLs in this file. |
| `assets/js/data-provider.js` | Add facade methods near line 64: `listImportBatches(filter)`, `saveImportBatch(batch)`, `commitImportBatch(batch)`, `rollbackImportBatch(batchId)`, `deleteImportBatch(id)`. Implement in `LocalProvider` near the document methods: batch CRUD via `_listFrom('documents', …)`/`_saveIn('documents', …)`; `commitImportBatch` writes targets with `batchId`, records `writtenIds`/`balanceBefore`, dispatches no DOM events itself; `rollbackImportBatch` decrypts each touched store, deletes matching ids, restores balances, marks batch `status:'rolled-back'`. No parsing in the provider. |
| `assets/css/app.css` | Add token-based styles: `.import-btn`, `.import-summary`, `.import-preview` (table, caption, sticky header, scroll container), `.confidence`, `.row-duplicate`, `.row-review`, `.import-actions`, `.import-status`. Keep 320px-up fluid behaviour consistent with `base.css:598-606`; no new hardcoded hex. |
| `sw.js` | `CACHE_NAME = 'vittimoney-v33'`; bump every `?v=32` to `?v=33` (§0 evidence); add PRECACHE entries for the three new JS files, the test harness and fixtures, and (Phase 2) the pdf.js files + LICENSE. Keep network-first for JS/CSS and cache-first for static assets (`sw.js:104-166`). |
| `privacy.html`, `login/index.html` | Copy update: optional statement import is local-only, only standard layouts, no raw file/file name stored, no content analytics, exports are plaintext backups. Keep existing promise at `privacy.html:60` / `login/index.html:71` accurate. |
| `TODO.md` | Add a tracked checklist for the phases in §7; record the DB-v1-vs-v2 documentation discrepancy. |
| `assets/js/analytics.js` | **No code change expected** — reuse `import_event` allowlist. Add a test assertion that an import with `fileName`/raw content is rejected by the existing sanitizer. |

`store.js`, `auth.js`, `crypto.js`, `modal.js`, `data-provider.js`'s existing `documents` validator, and the existing dashboard modules need no structural changes; `dashboard.js` only needs refresh events, which the new controller dispatches.

### 6.3 Tests (browser harness pattern)

`tests/statement-import.test.html` mirrors `tests/overview.test.html`: external scripts only, same CSP, `?v=33`, `#summary` + `#results`. `statement-import.test.js` asserts:

1. Module exposure (`window.VMStatementParsers`).
2. Standard bank CSV parses date/debit/credit/amount/redacted note and balance continuity.
3. Unknown CSV with no recognised header is rejected with zero rows and a named missing-token message.
4. Ambiguous date `03/04/2026` is rejected without explicit locale.
5. `redact()` removes 10+ digit account/UAN strings and long numeric runs in narration.
6. `fingerprint()` is stable for `accountId + date + amount + reference`; duplicates flagged.
7. Confidence weights: header missing → reject even with high row score; complete sample → ≥85.
8. Mapping: bank rows → transaction records with valid category from the existing allowlist; home loan → `monthsRemaining`/`annualRate` shape used by `VMRecordsMath.loanMetrics`; PPF/EPF → holdings with `type` in `VMHoldingMath.TAX_SAVING`.
9. `buildRollbackPlan()` returns correct `writtenIds` and `balanceBefore` snapshots.
10. No statement module contains `fetch(`/`XMLHttpRequest`/`sendBeacon` (static source check documented, plus runtime console check in browser).
11. `Analytics._sanitize('import_event', { fileName: 'x.csv', ... })` returns `null` (existing behaviour, regression guard).
12. Phase 2: image-only PDF stub returns the explicit "OCR not available" error; text PDF fixture extracts header + rows under CSP with no console violations.

### 6.4 Verification commands (no build step)

```bash
# Serve locally (no package.json, no bundler)
python3 -m http.server 8000
# Open http://localhost:8000/tests/statement-import.test.html -> expect "N/N passed"
# Open http://localhost:8000/dashboard/index.html -> manual commit + undo QA
```

```bash
# Static safety checks
grep -R --include='statement-*.js' -nE '\b(fetch|XMLHttpRequest|sendBeacon|WebSocket)\b' assets/js || true   # expect no output
grep -R -n '?v=32' . --exclude-dir=.git                       # expect no output after bump
grep -R --include='*.js' -n 'localStorage\|sessionStorage' assets/js/statement-*.js || true  # expect no output
git status --short                                            # only PLAN-statement-import.md until implementation
```

Also: run Lighthouse in Chrome DevTools on `dashboard/index.html` (light and dark) and the test harness — accessibility must remain **100**; check Console for CSP violations while importing a CSV and (Phase 2) a text PDF; verify the flow works with the browser offline after one online load (service worker cache).

---

## 7. Phased roadmap, acceptance criteria and risks

### Phase 0 — Fixtures and signature contract (design only)

**Deliverables:** five known-standard fixtures + five negative fixtures; documented header tokens and regexes; confidence rubric frozen.

**Acceptance:** a reviewer can point at a fixture and say definitively whether it is supported; no ambiguous date formats accepted.

**Risk:** over-fitting to one bank's export. Mitigation: keep signatures generic (column sets, not bank names); filename hints contribute only 10 points and are never stored.

### Phase 1 — MVP: CSV only, full UX and safety

**Deliverables:** `statement-parsers.js`, `statement-import.js`, four section buttons, shared modal, preview/edit/confirm, duplicate detection, encrypted batch in `documents`, commit + rollback, CSS, tests, cache bump, privacy copy.

**Acceptance criteria:**

- All five statement families work from CSV fixtures; unknown/image/PDF/XLSX files produce a clear rejection and **zero** IDB writes.
- Nothing is written before the confirm click; raw file bytes and file names never appear in IndexedDB or analytics.
- Imported rows appear in Accounts/Transactions/Loans/Investments; budget actuals and insights update through existing events; net-worth history refreshes; plan snapshot is untouched.
- Re-uploading the same file is flagged; duplicates default off; undo restores records and balances.
- `tests/statement-import.test.html` passes N/N; Lighthouse accessibility 100; no CSP or network console entries.
- `git status` shows only intended files; `sw.js` cache version and query strings bumped.

**Risks / mitigations:**

| Risk | Mitigation |
|---|---|
| Balance double counting | Import path never calls `adjustBalance`; closing-balance update is an explicit checkbox with `balanceBefore` captured for undo. |
| False-positive parse writes wrong data | Hard header gate + confidence + editable preview + explicit confirm. |
| Sensitive data in records/analytics | Redaction before target build; SHA-256 instead of file name; existing analytics allowlist; test assertions. |
| Large statement freezes UI | 10 MB / 5,000 row caps; parse on `change` with status text; cap synchronous work. |
| Stale cached JS after deploy | Bump `CACHE_NAME` and all `?v=` strings in HTML and `sw.js` (§0). |

### Phase 2 — Text-based PDF via self-hosted pdf.js

**Deliverables:** `statement-pdf.js`, vendored pdf.js + LICENSE, PDF detection in `detectType`, Phase 2 test cases, SW entries.

**Acceptance:** the same five families import from text-based PDF fixtures; scanned/image-only PDFs and password-protected PDFs are rejected with the exact guidance message; worker loads from `'self'` with no CSP violation; no network request beyond same-origin static assets; Lighthouse still 100.

**Risks:** pdf.js build may need a different script flavour or worker path; some banks emit text in reading order that breaks row reconstruction. Mitigation: pin and test one version, require header + row regex match, keep manual review, reject rather than guess. If CSP compatibility cannot be proven, keep Phase 1 CSV-only and do not weaken CSP.

### Phase 3 — Later, only with explicit product decision

- OCR/image statements: requires a deliberate CSP decision (`wasm-unsafe-eval`, self-hosted worker/language data) and larger cache; not compatible with the current strict posture.
- Additional source kinds already present in the analytics enum (`nps`, `salary`, `upi`) with their own signature registries.
- UI for `categoryRules` so users can persist narration → category mappings (store already exists at `store.js:10`, APIs at `data-provider.js:75-78`).
- Multi-statement income/expense suggestions for the plan snapshot, with explicit user apply.
- Dedicated `imports` store + DB v3 migration (§5.3), only if retention requirements justify it.
- Cloud provider: `DataProvider.setProvider(new CloudProvider(...))` already supported at the facade level; any remote phase needs fresh consent and a revised privacy policy.

---

## 8. Final note

**This is a PLAN ONLY. No source files were modified; the only file created is `/Users/shashikantjaiswal/Documents/code/vittimoney/PLAN-statement-import.md`.** Implementation should follow the phases above and re-verify the evidence table (especially `DB_VERSION = 2`, the unused `documents` store, and `CACHE_NAME = vittimoney-v32`) immediately before coding, since the repo may move between planning and implementation.
