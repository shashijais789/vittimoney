# VittiMoney — Product, Analytics & Monetisation Plan

> Owner decisions fixed for this plan: **user financial data stays on the user's device**
> (encrypted IndexedDB). **Neon is for analytics only, later — never for financial records.**
> **Google signup is deferred.** Login must stay easy and must not create a PII burden.
> Premium features may be charged for later. Plan date: 2026-11-26.

---

## 0. Executive summary

VittiMoney should win on a wedge the incumbents cannot easily copy: **a complete personal-finance
workspace where the money data never leaves the device. As of Nov 2026, the company receives nothing;
a later, separately consented remote phase would only receive anonymous aggregate product-usage counts
— never a balance, a transaction, a name, or an email.**

The product is not "another budgeting app". It is an **offline-first financial planning console**:
capture everything (manual, statement import, later India Account Aggregator consent), turn it into
a live net-worth/cash-flow picture, run Indian planning calculators (FIRE, SIP, tax, home loan) against
*your own* numbers, and get an on-device "what should I do next?" briefing every week.

Business model: free core, paid **Insights/Planning Pro** tier. Revenue comes from subscriptions,
not ads or data brokerage. That alignment is the sales story.

---

## 1. What exists today (verified, not assumed)

Evidence in this repo:

| Capability | Where |
|---|---|
| Encrypted profile create/unlock/lock/delete, versioned PBKDF2-HMAC-SHA256 (600k new / 100k legacy) → AES-GCM 256, session key in `sessionStorage`; 30-minute idle timeout and cross-tab lock | `assets/js/auth.js`, `assets/js/crypto.js`, `assets/js/store.js` |
| 24-word recovery phrase with mandatory one-time confirmation and direct unlock; passphrase/recovery encrypted backups with authenticated metadata and legacy restore | `assets/js/auth.js`, `assets/js/login.js`, `assets/js/data-provider.js` |
| Local-only opt-in analytics with strict field/enum/band validators and explicit forbidden keys | `assets/js/analytics.js:13–100` (no network calls) |
| Dashboard: net-worth hero + 6-month sparkline, monthly snapshots, KPIs, FIRE/plan summary, cash-flow, monthly budget, spending donut/trend, accounts, transactions with search/filters, goals, loans, investments, "My tools", export/import, lock | `dashboard/index.html:55–744`, `assets/js/dashboard.js` |
| On-device recurring-commitment detection, 90-day cash-flow outlook with safe-to-spend and low-balance date, and a weekly briefing with a plain-language disclosure | `assets/js/cashflow-forecast.js`, `assets/js/dashboard-cashflow.js`, `dashboard/index.html` |
| Statement import into accounts / transactions / loans / investments, with review + undo | `assets/js/statement-import.js`, `dashboard/index.html:676–720` |
| Six calculators: home loan, other loan, income tax, SIP goal, PPF, FIRE number | `calculators/*/index.html`, `dashboard/tools/*` |
| "Save to plan" bridge from calculators into the encrypted dashboard | `assets/js/plan.js` |
| Installable PWA shell (manifest + service worker) | `manifest.webmanifest`, `sw-register.js` |
| Inert Postgres/remote foundation (parked by owner decision) | `db/`, `server/`, `assets/js/remote-provider.js` |

Gaps that matter immediately: there is still no automated bank capture, no native mobile app, no
premium entitlement layer, and no remote analytics (the last is deliberate). `DataProvider.exportAll()`
still writes **plaintext JSON** for backward compatibility, but the recommended path is the encrypted,
recovery-compatible backup. Recovery phrase, recurring detection, 90-day cash-flow outlook, the weekly
briefing and local in-app alerts are shipped.

---

## 2. Positioning and customer

**One-liner:** *VittiMoney — the private money workspace. All your accounts in one encrypted view,
Indian planning calculators that use your real numbers, and a weekly action plan. Your data stays on
your device; today we learn nothing, and any later consented phase would only learn which features
help, never what you earn.*

**Elevator pitch (sales):** Free finance apps monetise your data; paid apps store your entire financial
life on someone else's server. VittiMoney does neither. It keeps your encrypted records on your own
machine, turns them into a net-worth and cash-flow picture, and tells you what to do next — using
FIRE, SIP, tax and loan calculators built for India. You pay only if you want the deeper planning tools.

**Primary personas**

1. **The Indian salaried planner (25–40)** — salary, SIPs, PPF/EPF, one home loan, wants FIRE number
   and tax estimate. Today uses Excel + 3 calculators. Job: "tell me if I'm on track."
2. **The household CFO (30–50)** — manages family budgets, multiple accounts, wants shared visibility
   without exposing data to a cloud vendor. Job: "give us a monthly money review in 10 minutes."
3. **The privacy-conscious professional** — refuses cloud finance apps, but wants modern UX and insights.
   Job: "I want Copilot-like clarity without Copilot-like data custody."

**Why they switch:** no email required, no bank-login credentials stored by us, no ads, no data sale,
works offline, India-first maths (₹, crore/lakh bands, old/new tax regime, PPF/EPF/NPS).
**Why they stay:** the weekly briefing gets measurably more useful as history accumulates — the
switching cost is their own data, which only they hold.

---

## 3. Competitive comparison (sources in §12)

| Product | Price (verified) | Strength | Weakness vs our wedge |
|---|---|---|---|
| **Monarch Money** | Core $99.99/yr or $14.99/mo; Plus $199.99/yr | Excellent connectivity, households, forecasting in Plus, no ads, pledges not to sell data | All financial data on their servers; USD pricing; requires account; no offline-first guarantee |
| **YNAB** | $109/yr or $14.99/mo, 34-day trial | Beloved zero-based method, goals, debt plan, share with up to 6 | Envelope method is a learning curve; single-currency per plan; direct import limited to US/CA/UK/EU; cloud-hosted |
| **Copilot Money** | $109/yr (intro $9/mo) | Beautiful UI, AI money assistant, 16k+ institutions, households coming | Apple-first, cloud-hosted, AI framing; no local-only mode |
| **Actual Budget** | Free / self-host | Local-first, self-hosted sync, optional E2EE, envelope budgeting, reports, bank sync (goCardless/SimpleFIN) | Self-hosting burden; developer-oriented; no India-first tax/FIRE calculators or polished onboarding |
| **India AA ecosystem (Sahamati)** | Consent-led data rail, 1,117 live entities, 17 AAs, 500M+ consents (Sep 2026) | Structured, consented bank/investment data without screen scraping | Acting as an FIU is a regulated onboarding burden; not needed for MVP; data flows to a registered entity, not purely device-local |

**The gap we occupy:** *the polish of Copilot/Monarch, the local-first ownership of Actual, Indian
planning maths nobody else bundles, and a company that literally cannot read your money data.*
That is a defensible story for press, App Store copy and word-of-mouth.

---

## 4. Missing features — prioritised backlog

### P0 — required for "worthy of regular use"
1. ✅ **Recovery phrase / encrypted recovery file (24 words).** Shipped: mandatory one-time confirmation,
   direct phrase unlock, and an authenticated encrypted backup envelope. No phrase or key is transmitted.
2. ✅ **Harden export to ciphertext.** Shipped: `exportEncryptedBackup()` emits a versioned, AAD-bound
   envelope and restores with either the passphrase or the recovery phrase; plaintext import remains for
   backward compatibility.
3. ✅ **Recurring transactions & subscriptions.** Shipped: local detection from imported records with a
   reviewable commitments list and annualised view.
4. ✅ **Cash-flow forecast (next 90 days).** Shipped: income, EMI, recurring commitments and average
   variable spend project safe-to-spend and the first low-balance date.
5. ✅ **Weekly briefing card** on the dashboard: factual observations + a suggested action, generated
   **on-device** from the user's own records with a plain-language disclosure (no LLM calls, no upload).
6. ✅ **Alerts** — in-app alerts on web, with local notifications available to a future mobile shell:
   budget ≥80%, projected low balance, unusual category spike, goal off-pace. Generated on-device from
   encrypted records; no push tokens or data are sent anywhere.

### P1 — planning depth (premium candidates)
7. ✅ **Debt payoff planner** — avalanche/snowball/extra-payment scenarios from the encrypted loan
   records, with payoff order, interest saved and a month-by-month schedule. Pure on-device math; no upload.
8. ✅ **Scenario simulator** — "if I invest ₹5k more / retire at 55 / get a 10% raise" — reuses the FIRE,
   SIP and tax engines; shows a labelled fan chart, differing targets and local-only disclosures.
9. ✅ **Tax planner for India** — old/new regime comparison from the encrypted snapshot, 80C/80D/NPS
   headroom, an unsaved extra-80C what-if, and explicit capital-gains verification notes. Reuses
   `VMFinance.tax()` instead of duplicating slabs.
10. ✅ **Goal pacing & emergency-fund runway** — bank/cash-only months covered, required monthly SIP,
    visible assumed-return projections, unsaved what-if controls and honest overdue/no-plan states.
11. ✅ **Custom reports** — filter by account/category/date/type, save encrypted local views, preview grouped
    totals and export spreadsheet-safe CSV with a plaintext confirmation. No report data is uploaded.
12. ✅ **Household view** — merge two encrypted exports locally into a joint view; no shared server account.
    Decision shipped in v57 (Nov 2026): a decrypt-only, **in-memory** preview. Two encrypted backups are
    decrypted locally and merged in memory only; nothing is persisted, exported, uploaded or sent to
    analytics. File names, profile names, narration, notes and raw ids are never shown and never used
    in dedupe keys. `DataProvider.decodeEncryptedBackup()` verifies the secrets and writes nothing;
    the explicit, user-triggered dashboard preview uses the pure `VMHouseholdMerge` engine.
13. ✅ **On-device auto-categorisation rules** — literal case-insensitive matching over an encrypted
    local-only `categoryRules` store, a reviewable dashboard manager, and import-preview suggestions
    with apply/undo before saving. No rule or statement text is uploaded; no regex or remote sync.

### P1.5 — capture speed (v100 · shipped)
- ✅ **Quick add + pasted SMS** — a one-line entry parser and an on-device bank/card/UPI SMS reader feed
  the same encrypted write path as the form. Message text is never stored; OTPs/reminders are skipped;
  likely duplicates start unticked. This is the manual-entry answer to bank sync until AA import exists.

### P2 — data capture and platform
14. **India Account Aggregator consent import** as an *optional* FIU integration — user consents, data
    is fetched and immediately encrypted on device. Only start after regulatory/operational review.
15. **Native shell (Capacitor)** with OS keystore + biometric unlock, SMS share-sheet parsing, widgets.
    WebView IndexedDB stays separate from the browser's; encrypted file/LAN exchange is the bridge.
16. **Multi-currency per account with user-provided rates** — never invent FX conversion; keep the
    current display-only currency selector honest.
17. ✅ **Document vault** (v96 · shipped) — encrypted policy/property/deed metadata with expiry status,
    user-chosen reminder windows and on-device-only storage; no files are uploaded or stored.

---

## 5. On-device analytics & insights (product side)

All of this runs against the user's decrypted records, in the browser/WebView, and produces output
only to that user.

- ✅ **Net-worth trajectory (v58 · shipped)** — keep the existing 6-month view as the default with an
  optional 24-month trend, built only from encrypted on-device snapshots and transactions decrypted in
  memory at view time; use an injected clock for deterministic month boundaries; label carried-forward
  months **estimated**; call **other change** a residual, never market growth, a market return or an
  investment gain; make no external calls and send no analytics events; use no advice language. Show no
  account names, notes, narration or raw ids, and format amounts in INR via `VittiCurrency`.
- ✅ **Transaction check-up (v59 · shipped)** — generated on-device from saved encrypted transactions
  and detected recurring series; flags only possible duplicate charges and stale recurring payments
  needing review. Review prompts, not advice: no writes, no uploads, no analytics events and no
  external calls. A prompt shows only category, amount, date and reason — never note, account name,
  raw id or other profile data — with safe in-page links only. Refund-to-spend matching remains
  deferred and is not part of this check-up.
- ✅ **Cash-flow health (v61 · shipped)** — descriptive three-**complete**-month income/expense averages plus a **recorded** savings-rate band and volatility band. Exact boundary: built only from encrypted on-device transactions decrypted for the view; never fabricate partial months; recorded-only, so not advice and not a benchmark against other users. It writes nothing, makes no external calls, uploads nothing and emits no analytics events, and shows no notes, account names, raw ids, categories or other profile data.
- ✅ **Data check (v62 · shipped)** — a read-only, on-device record-integrity review built only from
  encrypted accounts, transactions, import batches and net-worth snapshots decrypted for the view.
  Exact boundary: fixed review prompts carry counts only for invalid transaction fields, transactions
  pointing to a missing account, imports that did not complete, and fewer than two complete months of
  snapshots; results are capped. It never shows notes, account names, raw ids, filenames, categories,
  dates or amounts; it makes no writes, no auto-fix, no external calls, no uploads and no analytics
  events. Review prompts are not advice. No backup-recency or backup-verification claim is implied
  (there is no persisted export marker).
- ✅ **Allocation check (v60 · shipped)** — compares an illustrative four-bucket mix
  (emergency / tax-saving / debt funds / equity) against the saved risk profile; outputs an illustrative
  *range* and a nudge, never a specific investment recommendation. Exact boundary: built only from
  encrypted on-device accounts, holdings and loans decrypted in memory, reusing the existing `VMFinance`
  weights; the profile selector is an unsaved local what-if; loans and gold/other holdings are context
  only. It writes nothing; no external calls, uploads or analytics events; shows no account, holding
  or loan names, notes, raw ids or other profile data.
- ✅ **Backup readiness check (v63 · shipped)** — exact boundary: a decrypt-only, on-device verification
  of one selected encrypted backup using its passphrase **or** 24-word phrase. Output is limited to the
  schema version, per-store record counts and the total, plus fixed count-only review prompts; no record
  content. It imports nothing, writes nothing, uploads nothing, logs nothing and counts nothing in
  analytics; wrong or tampered secrets, plaintext JSON and oversized files yield only generic errors,
  and inputs are cleared after each attempt. It shows no names, notes, amounts, ids, file names, profile
  names, exact dates or secrets, and never claims a backup is recent because no export marker is persisted.
- ✅ **Local-first typography (v64 · shipped).** Exact boundary: Inter and JetBrains Mono are self-hosted
  as `.woff2` under `assets/fonts/` with SIL OFL 1.1 notices, so the site makes **zero third-party asset
  requests** (no Google Fonts, no tracking/analytics, no cloud activation) and no financial logic changed.
  The static host still sees ordinary page requests and IPs in server logs, nothing typed is sent anywhere,
  and no claim of zero network metadata is made.
- ✅ **Dashboard views (v65 · shipped).** Exact boundary: `dashboard/index.html` gains a `#dashScreens` nav
  with a calm default Overview (net-worth hero, monthly snapshots, local alerts) and dedicated Money,
  Records, Planning and Vault views holding the detail work; a legacy "All sections" view remains. This is
  presentation/IA only: no new physical pages, no new data stores, no financial logic changed, no writes,
  no network calls, no remote analytics and no third-party assets. All existing section ids, deep links
  (e.g. `#holdingsSection`) and the grouped `#dashRail` section index still work; view state is a URL hash
  (`#screen=name`) plus a per-tab session preference. Every screen stays on-device and local-only, nothing
  is sent anywhere, and the v64 static-host/IP caveat still applies — no claim of zero network metadata.
- ✅ **Overview next actions (v66 · shipped).** Exact boundary: the calm Overview ends with two deterministic
  local cards selected only from saved counts and an injected cash-flow summary — add a first account,
  record a first transaction, or keep/review local cash-flow history — followed by a constant
  "Verify an encrypted backup" card. Hrefs are allowlisted to the existing Records, Money and Vault
  sections; no new physical pages or data stores, no new reads/writes, no network calls, no analytics and
  no advice or benchmark language. No names, notes, amounts, dates, categories or ids reach the cards, and
  no export date is stored or claimed, so no backup recency is implied. The v64 static-host/IP caveat still
  applies — this is not a claim of zero network metadata.
- ✅ **Account-only dashboard navigation (v67 · shipped).** Exact boundary: `#dashScreens` and
  `#dashRail` are presented in a closed-by-default overlay attached to the global top nav, present
  only for a signed-in user on the dashboard. All section ids, hashes and deep links are unchanged,
  and these controls appear only in global top navigation — never as a second navigation in `main`.
  This is presentation/IA only: no new data stores, no financial logic changed, no writes, no network
  calls, no remote analytics and no third-party assets. Disclosure is complete (trigger state, close,
  Escape, outside click and focus return), accessible and fits 390px; the v64 static-host/IP caveat
  still applies.
- ✅ **Spend-based budget starting point (v68 · shipped).** Exact boundary: the Monthly budget card
  derives a descriptive starting point only from the user's own last three complete calendar months of
  recorded, allowlisted expenses, using an injected local day. It is not advice, a target or a benchmark;
  partial history reports honest coverage and never offers an apply action. `Use these amounts` only
  dispatches a local prefill event into the existing budget form — no record is saved and no
  `vm:budget-changed` event fires until the existing Save button is used. The summary has fixed keys and
  shows no dates, notes, account names, ids or other profile data. There are no writes on view, no
  external calls, no uploads and no analytics; the v64 static-host/IP caveat still applies.
- ✅ **Restored-page session guard (v69 · shipped).** Exact boundary: lock and delete-profile use
  history replacement so an authenticated dashboard is not left in browser history; protected pages
  blank on a persisted bfcache-style `pagehide` and a pure `VMSessionGuard.decide()` revalidates only
  injected session, lock-epoch and idle facts on a persisted `pageshow`. A failed check stays blank and
  redirects to login; successful restore unblanks. No change to the KDF (600k new / 100k legacy), the
  30-minute idle policy or the encrypted on-device storage model; no new plaintext secrets, network
  calls, uploads or analytics. This does not claim universal browser bfcache behavior or zero data in
  memory, and the v64 static-host/IP caveat still applies.
- ✅ **Calculator rate validation (v70 · shipped).** Exact boundary: a pure `VMFinance.validRate()`
  guard checks the raw interest-rate / expected-return input (and the SIP goal planner's inflation
  rate when enabled) on the public calculators and their signed-in twins. Blank or non-numeric
  values show an explicit inline error with no false `₹0.00`/`NaN%` result; zero remains a valid
  rate and valid calculations are unchanged. The guard reads no DOM, clock, storage, network or
  console; there are no new writes, external calls, uploads or analytics events, and the v64
  static-host/IP caveat still applies.
- ✅ **Calendar-day record dates (v71 · shipped).** Exact boundary: a pure frozen `VMCalendarDay.day()`
  accepts strict `YYYY-MM-DD` values and T/space-suffixed stamps, validates the calendar with integer
  leap-year arithmetic and returns only the canonical day or `''`. Insights, budgets, cash-flow
  forecasts, report rows, goal pacing, dashboard records, transaction check-ups and household merge use
  that one boundary; impossible and malformed dates still fail closed. No timezone shift, clock read,
  DOM/storage access, external call, upload or analytics event; the raw `from`/`to` string filter in
  `assets/js/data-provider.js` remains out of scope. The v64 static-host/IP caveat still applies.
- ✅ **Failed-delete balance rollback (v72 · shipped).** Exact boundary: the dashboard reverses the balance
  delta before `DataProvider.deleteTransaction`. A delete failure triggers a compensating `saveAccount`, keeps
  the transaction and shows `#txDeleteError` about restoring the balance; if that save also fails, the error
  explicitly says the balance could not be restored automatically and never claims a clean undo. Either way
  state is reloaded so in-memory balances match persisted records. No cloud sync, network calls or storage-schema
  change, and no new analytics or uploads; the v64 static-host/IP caveat still applies.
- ✅ **Honest home-loan start date (v73 · shipped).** Exact boundary: neither twin supplies a
  fabricated start date. A fresh page stays empty, does not auto-run and shows no paid-EMI progress
  until the user enters a real date; Calculate without one asks for a start date. Both twins state
  that the estimate assumes every EMI was paid on time and is not a record of payments. Saved plans
  restore unchanged. No network calls, store-schema or pricing change; the v64 static-host/IP caveat
  still applies.
- ✅ **Committed IndexedDB writes (v74 · shipped).** Exact boundary: `Store.put`, `Store.delete` and
  `Store.clear` settle on the IndexedDB transaction rather than the individual request: commit
  resolves, abort/error rejects instead of falsely confirming success. Reads (`get`, `getAll`,
  `count`) and `open` are unchanged. No plaintext, no data leaves the device, and no storage-schema,
  KDF or network change; the v64 static-host/IP caveat still applies.
- ✅ **Anomaly detection (v97 · shipped)** — a category spike is flagged only when spend so far this
  month is **more than 2× the median of the trailing three complete months** and at least ₹1,000 above
  that median. Duplicate charges and stale recurring payments ship separately in the transaction
  check-up. Refund-to-spend matching remains open; there is no new detection engine, schema change,
  upload or analytics event, and the alerts card states the rule in its "why am I seeing this?" disclosure.
- ✅ **Progress narrative (v101 · shipped as Month in review)** — "FiRE targetgap fell by ₹X this month because you saved ₹Y and markets added
  ₹Z"; ties calculators to real records (the "save to plan" bridge already exists).
- ✅ **Decision prompts (v98 · shipped)** — up to two question-shaped review prompts on Overview, chosen
  from the runway and tax plan already computed locally: a cash-buffer surplus or gap, and unused 80C
  room when either regime estimates tax and the room is at least ₹1,000. Each prompt deep-links to the
  matching Planner calculator and discloses its exact numeric inputs. No new financial math, schema
  change, upload, analytics event or advice language; names, notes and ids never reach a prompt.
- ✅ **UX-review fixes (v99 · shipped)** — the 36-item independent review is triaged in
  `docs/ux-triage-2026-12-04.md`. This release lands the safe fixes: sign-in redirect reasons, a shared
  login footer, Tools naming in the anonymous nav, per-screen dashboard headings, a Record-transaction
  shortcut on an empty Overview, Settings deep links, a direct Vault → Tools link, FIRE and Data Check
  copy, and a required First EMI marker. It also fixes the section filter that hid page-owned content,
  restoring the Accounts and Planner page headings. No storage-schema, KDF, network or analytics change.
- 🚧 **UX-review fixes (v100 · in progress)** — the 5 Dec review (`docs/ux-review-2026-12-05.md`) and the
  3 Dec review map to one ordered backlog in `docs/implementation-plan-2026-12-05.md` (v100–v103 plus
  owner-blocked items B1–B5). Implemented so far in the uncommitted working tree: calculator save
  semantics (#23) — anonymous "Save inputs" vs signed-in "Save run", a Reset control, and a restore
  notice; truthful privacy/login copy (W1); a passphrase strength meter (W6); the Overview summary
  (W2); guided setup progress and working empty states (W3); estimated/recorded labels with honest
  first-month history (W4); and a promoted "Safe to spend this week" card on Money (W5). W8 then
  reordered Money around finance priority (This week → budget vs actual → monthly review →
  attention → outlook) and moved "Desired vs actual" to Planning; W9 added the Planning dependency
  card with one snapshot editor, named rupee gaps in the allocation check, and split ownership so
  the Planner page owns the calculator workspace + saved runs while the Planning screen owns plan
  detail and household preview. W10 then sized the Planner iframe to its content via `postMessage`
  and `ResizeObserver`, added a saved-run → record hand-off that writes only on an explicit save,
  and opted Planner calculators into a clearly announced, editable snapshot prefill with canonical
  tool names across Tools, Planner tabs and dashboard links. Not yet released; no commit or push
  without owner authorization.

**Guardrails:** no external AI/LLM calls, no "advice" language, no benchmark against other users'
financial data (we cannot see it), and every card has a "why am I seeing this?" disclosure.

---

## 6. Collecting analytics safely without PII (tech side)

### 6.1 Principles
1. **Financial data never leaves the device.** No transaction, balance, holding, note, filename,
   account ID, PAN, phone or email ever enters an analytics payload.
2. **Device-first.** `assets/js/analytics.js` already implements opt-in, local-only events with strict
   validators (`FIELD_VALIDATORS`), an allowlist (`ALLOWED_FIELDS`) and a forbidden-key list including
   `name`, `email`, `phone`, `aadhaar`, `pan`, `accountNumber`, `upi`, `ip`, `deviceId`, `userAgent`,
   `location`, `exactDate`, `timestamp`. **Reuse this as the only event boundary.**
3. **Aggregate-only upload, later, with fresh consent.** Nothing is uploaded at all until the owner
   authorises a remote phase and the user explicitly opts in again (separate consent version).
4. **No identifiers at all.** No user ID, install ID, session ID, cookie, IP stored, user-agent, or
   cross-device linkage. Uploads are one-way daily counters, not per-session events.

### 6.2 What may be counted (allowlist)

| Dimension | Allowed values |
|---|---|
| `event` | `profile_created`, `unlock_success`, `calculator_run`, `import_parsed`, `insight_viewed`, `backup_exported`, `upgrade_clicked` |
| `platform` | `web`, `ios`, `android` |
| `app_version_major` | integer |
| `cohort_age_band` | e.g. `25–34`, `35–44`, `45+` |
| `cohort_income_band` | e.g. `₹50k–₹1L/month` |
| `cohort_savings_rate_band` | e.g. `20–30%` |
| `tool` | enum from `analytics.js` |
| `parse_status` | enum from `analytics.js` |
| `count` | integer ≥ 1, aggregated per calendar day |

Everything is a band or an enum. **No exact dates, no free text, no order of events, no IP.**

### 6.3 Server rules (Neon, later)

Draft schema is in `db/analytics.sql` (**not deployed**). Shape:

```sql
-- analytics only. No user_id, no ip, no raw payload, no timestamp finer than a day.
create table analytics_daily_rollup (
  day               date    not null,
  event             text    not null,
  platform          text    not null check (platform in ('web','ios','android')),
  version_major     smallint not null,
  age_band          text    not null,
  income_band       text    not null,
  savings_band      text    not null,
  n                 integer not null check (n > 0),
  primary key (day, event, platform, version_major, age_band, income_band, savings_band)
);
```

- **k-anonymity gate:** reject/collapse any cell where `n < k` (start with **k = 20**) into a single
  `other` bucket; never store a unique combination. Optionally add small random noise to counts.
- **Validation at the edge:** re-run the same allowlist/enum validators server-side; reject any payload
  with an unknown key. Fail closed.
- **No request logs with IPs** at the analytics endpoint; no CDN access logs retained for it.
- **Retention:** 13 months, then hard delete. User can withdraw consent; withdrawal stops future
  uploads and deletes any in-flight daily batch (there is no profile to delete because there is no ID).
- **CSP:** add only the analytics API origin to `connect-src`; no third-party script, no Google
  Analytics, no ad pixel, no session replay. Neon holds rollups only — never the `db/schema.sql`
  financial-record tables.
- **Operational burden:** one table, one ingest endpoint, one cron for rollup/deletion. No user
  database, no auth on the analytics endpoint beyond a shared app token, no GDPR subject-access
  workflow for financial data because we never hold it.

**Benchmark used as reference:** Plausible's model — no cookies, no personal data, daily-reset
identifier, no cross-site/device/time tracking, open source, no consent banner needed for such minimal
collection. We go further: we don't even keep a daily random ID; we send counts.

### 6.4 Metrics we can actually act on
Activation = profile created → onboarding saved → first calculator result → first "save to plan".
Retention = weekly briefing opened, transactions added, budget reviewed. Quality = parse success rate
by source kind, unlock failure rate, export rate. Upgrade = `upgrade_clicked` / `paywall_viewed` counts.
All of these are counts by day and coarse cohort — enough to run the business, useless for profiling a
person.

---

## 7. Easy login and account model

- **No email, no server account for money data.** Profile name + passphrase only; data key derived
  locally. This is already the fastest possible "signup" and the strongest privacy claim.
- **Add a 24-word recovery phrase / encrypted recovery file (P0)** so "easy" does not mean "fragile".
- **Mobile:** OS keystore wraps the data key; biometric unlock unwraps it. Raw passphrase never stored.
- **Google signup stays deferred.** It answers identity, not decryption, and with no cloud sync it adds
  little. If revisited, it must never become the key to the data.
- **Premium entitlement must not become a PII account.** Prefer app-store/IAP receipts or an opaque
  signed licence token verified locally; never require an email to use core features.

---

## 8. Premium design (chargeable later)

**Free forever:** all six calculators, encrypted profile, accounts/transactions/loans/goals/holdings,
monthly budget, spending insights, statement import, local analytics, encrypted export.

**Insights Pro (suggested ₹999/yr or ₹149/mo — undercuts every verified competitor's USD pricing):**
- 90-day cash-flow forecast + safe-to-spend
- scenario simulator and debt-payoff optimiser
- India tax planner (regime comparison, 80C/80D/NPS utilisation, CA-ready summary)
- custom reports, 24-month history, unlimited snapshots
- on-device anomaly/subscription detection and weekly briefing
- PDF/CSV exports and encrypted-backup reminders
- priority support

**Family:** shipped free in v57 as a decrypt-only, in-memory household preview of two encrypted
exports; no shared server account and no third party holding the combined data. Not a paid feature.

**Paywall ethics:** never paywall the ability to see or export your own data; never gate security
fixes; never show ads. Trial = 14 days, one-click cancel, no card required on web where possible.

---

## 9. Roadmap and acceptance criteria

| Phase | Scope | Done when |
|---|---|---|
| **0 — Trust basics (shipped)** | Recovery phrase, encrypted export, harden CSP/docs, idle timeout, cross-tab lock | Restore from recovery phrase works in E2E; exported backup contains no plaintext; `npm test` green |
| **1 — Weekly usefulness (shipped)** | Recurring detection, 90-day forecast, weekly briefing, local alerts, household preview | A seeded profile produces a briefing with correct inputs; no network origin except fonts; axe = 0 |
| **2 — Planning tools (shipped free)** | Debt planner, scenario simulator, tax planner, reports, categorisation rules | Opaque entitlement is design-only; every feature works unpaid with no account |
| **3 — Analytics (owner-approved only, paused)** | Consented aggregate rollups to Neon | Payload contains only §6.2 fields; k-anonymity gate enforced; no IP/logs; privacy page updated |
| **4 — Capture & mobile (paused)** | AA consent import feasibility, Capacitor shell, keystore/biometrics | Sample consented statement imports locally; biometric unlock never uploads a key |

Release gate throughout: `npm test` (static + contract + Playwright E2E), axe accessibility 0,
CSP unchanged except explicit reviewed additions, INR default, no tracking SDKs.

---

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| "Local-only" means no cross-device magic | Be explicit in marketing; sell encrypted file/LAN transfer as a feature, not a limitation |
| Losing passphrase looks catastrophic | Recovery phrase P0; prominent onboarding copy; encrypted backup reminders |
| Analytics perceived as spyware | Publish the exact allowlist and Neon schema; k-anonymity; opt-in with fresh consent; no third-party scripts |
| Competitors' bank sync convenience | File/AA import is good enough for MVP; AA gives consent-led parity in India later |
| Monetisation without accounts | Opaque licence tokens / IAP; never require PII for core use |
| Feature bloat | Free core stays small; depth goes behind Pro; every feature must support a weekly habit |

---

## 11. Delivery status and next actions (no owner input needed)

1. ✅ P0 recovery phrase, encrypted backup, idle timeout and cross-tab lock are implemented and gated.
2. ✅ Recurring detection, 90-day forecast, weekly briefing, local alerts and household preview are
   implemented against encrypted on-device records.
3. ✅ v64 shipped local-first typography with zero third-party asset requests and verified offline font
   coverage; v65 ships the dashboard view split — Overview/Money/Records/Planning/Vault with legacy
   "All sections" and deep links preserved, and no financial logic changed.
4. ✅ v66 ships two deterministic local next-action cards on Overview, with safe links into
   Records/Money/Vault, no record content, no export-date claim and no network, analytics or writes.
5. ✅ v67 ships the account-only dashboard navigation overlay: `#dashScreens` and `#dashRail` live
   only in global top navigation on the signed-in dashboard, ids/hashes/deep links are preserved,
   no data or network behaviour changed, and keyboard disclosure, accessibility and 390px fit are
   covered by E2E.
6. ✅ v68 ships a spend-based budget starting point from the user's own last three complete months:
   descriptive only — not advice, a target or a benchmark — with no save until the existing Save button,
   no record content shown and no view-time writes, network calls or analytics.
7. ✅ v69 ships the restored-page session guard: lock/delete use history replacement, protected pages
   blank and revalidate injected session/epoch/idle facts on a persisted restore, and a failed check
   stays blank and redirects to login. No KDF, idle-policy or storage-model change; no network,
   analytics or new plaintext secrets. No claim of universal bfcache behavior or zero data in memory,
   and the v64 static-host/IP caveat still applies.
8. ✅ v70 ships calculator rate validation: blank or non-numeric rate (and optional SIP inflation)
   inputs show an explicit error instead of `₹0.00`/`NaN%`, zero remains valid and valid calculations
   are unchanged. The pure guard makes no DOM/clock/storage/network calls; there are no new writes,
   uploads or analytics. The v64 static-host/IP caveat still applies.
9. ✅ v71 ships the shared calendar-day boundary for local records carrying ISO timestamps: insights,
   budgets, forecasts, reports, goals, check-ups and household merge read the calendar day without a
   timezone shift or clock read; invalid dates still fail closed. No network, upload or analytics, and
   the `data-provider.js` raw date filter stays out of scope. The v64 static-host/IP caveat still applies.
10. ✅ v72 ships failed-delete balance rollback: a delete failure restores the balance and keeps the record;
    a rollback failure says the balance could not be restored automatically instead of claiming a clean undo.
    No cloud/network/storage-schema change, and the v64 static-host/IP caveat still applies.
11. ✅ v75 ships an honest 90-day projection gate: a pure `VMCashflow.hasProjectionInputs()` check needs
    a positive income and a positive expense with valid dates in the trailing three-month window. Until
    both exist the dashboard shows dashes, an empty sparkline and an explicit "add income and expense"
    note — no ₹0 assumption is presented as a calculated result. All figures still come only from the
    user's on-device encrypted records, and sufficient inputs keep the existing projection unchanged.
    No network, store-schema or pricing change; the v64 static-host/IP caveat still applies.
12. ✅ v76 ships honest PPF rate copy on both twins: the prefilled `7.1` rate is only an editable
    assumed annual rate, with no current or official-rate claim, an "edit to your own rate" note and
    point-of-result caveats; the signed-in twin also links to the Disclaimer. Rate validation, maths
    and local Save/restore are unchanged. No network, store-schema or pricing change; the v64
    static-host/IP caveat still applies.
13. ✅ v77 ships copy-only public-page honesty: the first landing CTA is the ungated "Try a calculator"
    link to Tools, with "Create a profile" secondary; sample figures are explicitly labelled and the
    hero says estimates are for planning, not advice. Landing, Tools and About now say calculator
    entries stay on this device, with no claim of zero network metadata. No network, store-schema,
    pricing or auth change; the v64 static-host/IP caveat still applies.
14. Keep Neon/analytics, Google signup and native mobile paused as decided.
15. ✅ v79–v94 ship the three-destination signed-in workspace (Dashboard, Accounts, Planner), trust-footer
    parity, Settings, Overview-first landing, and in-place modals for Investments/Accounts/Loans with exact
    hash/scroll preservation and focus return. Navigation submenus are owned by the primary destinations;
    the name menu is limited to Profile settings, Preferences and Log out.
16. ✅ v95–v96 ship keyboard-only focus feedback polish and the encrypted document vault: encrypted names,
    numbers, expiry dates, notes and reminder windows with honest expiry bands and no file uploads, network
    calls, writes on view, advice language or analytics.
17. ✅ v97 ships honest category-spike detection: more than 2× the median of the trailing three complete
    months with a ₹1,000 delta floor, stated in the alerts disclosure. No refund matching, new detection
    engine, schema change, upload or analytics event.

Owner input still needed only for: final product sign-off on the public/default `00000000` passphrase and
the removal of in-app recovery/deletion UI, brand/pricing sign-off, IAP or licence provider, and authorising
a remote-analytics phase (Neon project + consent wording). None of these block the next §5 insight.

---

## 12. Sources consulted (direct fetches, 2026-11-26)

- Monarch Money pricing & positioning: https://www.monarchmoney.com/pricing
- YNAB pricing, import regions, multi-currency limitation: https://www.youneedabudget.com/pricing/
- Copilot Money features, pricing, privacy claims: https://copilot.money/
- Actual Budget local-first/E2EE/sync/import features: https://actualbudget.org/
- Plausible privacy model (no cookies/PII/cross-device tracking): https://plausible.io/privacy-focused-web-analytics , https://plausible.io/docs
- India Account Aggregator ecosystem stats and PFM use case: https://sahamati.org.in/

Repository evidence: `TODO.md`, `PLAN-mobile-google-postgres.md`, `assets/js/analytics.js`,
`assets/js/data-provider.js`, `dashboard/index.html`, `tools/index.html`.
