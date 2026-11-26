# VittiMoney — TODO

## ✅ Resolved (macOS permission lock)
ACL lock blocked unlink/rename on old `index.html`, `calculators/home-loan/index.html`, `assets/favicon.svg`. Fixed by write-over (`cp index.new.html index.html`) since TCC allowed truncate+write; then removed the `.new.html` staging files and `assets/favicon.svg`.

## 🚀 Launch
- [ ] Commit locally; push to `origin` (shashijais789/vittimoney) only when explicitly authorized
- [ ] GitHub Pages: Settings → Pages → Deploy from branch `main`, root `/`
- [ ] DNS for `vittimoney.com`: A records → 185.199.108.153 / 109 / 110 / 111 (or CNAME `www` → `shashijais789.github.io`)
- [ ] After deploy: verify `https://vittimoney.com/` serves the landing page and all pages resolve
- [ ] Verify OG previews on WhatsApp/Twitter (og:image only works once live on the domain)

## 🔐 Web app — local-first MVP (login + dashboard) — ALL DONE
- [x] Optional encrypted profile, dashboard, accounts/transactions, export/import, lock
- [x] "Save to account" bridge from calculators into the dashboard
- [x] Add CSP (inline scripts moved to external JS files)
- [x] Edit accounts and transactions
- [x] Goals and loans UI
- [x] Monthly budget with category limits and actual-vs-budget tracking
- [x] Spending insights: category breakdown and six-month trend
- [x] Encrypted investment holdings / portfolio UI

## 🎛️ Dashboard overview polish (v28)
- [x] Homepage-style snapshot hero (sparkline + Saved/Invested/EMIs) and 4-KPI strip
- [x] Fix permanently-open, blank "Edit your money snapshot" panel
- [x] Compact snapshot card; signup's dedicated snapshot step remains first-run form
- [x] Pencil-icon overlay edit for snapshot, accounts, transactions, budget, goals, loans, holdings
- [x] Fluid layouts from 320px up (auto-fit grids, small-screen spacing, focus-safe modal)
- [x] Sticky, grouped dashboard section index with active-link tracking
- [x] Transaction search + type/category/month filters, result count and Show all
- [x] Encrypted monthly net-worth history powering the six-month trend
- [x] Friendly tax-status labels instead of raw internal `status` strings
- [x] Fix "Desired vs actual" value overflow on all screen sizes

## 📱 Mobile app (separate future project — NOT part of this web app)
The web app stays local-first and device-only. PWA + encrypted backup file is
the bridge until a native shell exists. No native build tooling in this repo.
Decision details: `PLAN-mobile-sync.md`.
- [x] Installable PWA shell and encrypted backup/restore bridge
- [ ] Native shell with device keystore / biometric unlock
- [ ] SMS parsing (Android User Consent API; iOS share sheet)
- [ ] Optional same-Wi-Fi encrypted record exchange (no cloud copy)

## ⏸️ Paused (revisit only with an explicit decision)
- [ ] Supabase provider + phone OTP + Razorpay subscriptions — paused; needs
      credentials and a decision on whether cloud sync fits the privacy positioning
- [ ] Google signup — deferred (identity only; no cloud sync to justify it yet)
- [ ] Remote analytics to Neon — later, consented, aggregate counts only;
      draft schema in `db/analytics.sql`, never financial records
- [ ] Native mobile app — separate project; PWA + encrypted file bridge first

## 🧭 Product direction (v56 · 2026-11-26)
- Financial data stays on the user's device (encrypted IndexedDB); no cloud copy.
- Product/competitor/pricing/analytics plan: `PLAN-product-strategy.md`.
- Mobile decision: `PLAN-mobile-sync.md`.
- [x] 24-word recovery phrase with mandatory confirmation before profile commit
- [x] Direct recovery-phrase unlock when the passphrase is forgotten
- [x] Passphrase / recovery-phrase encrypted backup and restore
- [x] Versioned PBKDF2 (600k new, 100k legacy) with authenticated backup metadata
- [x] Recurring detection, 90-day forecast and on-device weekly briefing
- [x] Local in-app alerts for budget pressure, low balance, category spikes and off-pace goals
- [x] Debt payoff planner with avalanche/snowball and extra-payment scenarios from saved loans
- [x] Local scenario simulator with return-band fan chart and honest target disclosures
- [x] India tax planner with old/new regime comparison, 80C/80D/NPS headroom and local what-if
- [x] Goal pace and emergency-fund runway from encrypted goals, loans and bank/cash accounts
- [x] Explicit plaintext-export confirmation and complete remote-provider facade parity
- [x] Social-preview metadata on all public and legal pages with a Playwright regression
- [x] Installable PWA PNG icons (180/192/512) with manifest and precache coverage
- [x] Custom reports with encrypted saved views, safe CSV export and stale-refresh guards
- [x] Local auto-categorisation rules: literal case-insensitive matching, encrypted
      on-device storage, reviewable import suggestions with apply/undo, and no remote sync
- [x] Honest public disclosures: Google Fonts requests, time-scoped device-only claims,
      point-of-result calculator disclaimers and correct heading semantics
- [x] Profile deletion clears encrypted reports; marker-less profiles recover and back up
      with the KDF that actually unlocked them
- [ ] Premium tier implementation and opaque entitlement layer (design only;
      nothing is charged yet)

## 🧭 Product direction (v57 · 2026-11-26 · shipped)
- [x] In-memory household preview from two encrypted exports: decrypt locally and merge in memory
      only; persist nothing, export nothing, upload nothing and send nothing to analytics. File names,
      profile names, narration, notes and raw ids are never shown or used in dedupe keys. Shipped with
      a dash preview, `DataProvider.decodeEncryptedBackup()` and a pure merge engine.
- [x] Session hardening: 30-minute idle timeout and cross-tab lock (locking one tab signs out the
      others), with safe return paths and no new plaintext secrets in storage.

## 🧭 Product direction (v58 · 2026-11-26 · shipped)
- [x] Honest 24-month net-worth trajectory (6M default, 24M optional) — decrypt-only from encrypted
      on-device snapshots and transactions; injected clock for deterministic month boundaries;
      carried-forward months labelled estimated; "other change" shown as a residual, never as market
      growth or returns; no external calls, uploads or analytics events; no advice language; no account
      names, notes, narration or raw ids shown; INR via `VittiCurrency`.

## 🧭 Product direction (v59 · 2026-11-26 · shipped)
- [x] **Transaction check-up** — on-device review generated locally from saved encrypted transactions
      and detected recurring series. It flags only possible duplicate charges and stale recurring
      payments needing review, as review prompts (not advice), with no writes, no uploads, no analytics
      and no external calls. Prompts show only category, amount, date and reason — never note, account
      name, raw id or other profile data — with safe in-page links only.

## 🧭 Product direction (v60 · 2026-11-26 · shipped)
- [x] **Allocation check** — compare an illustrative four-bucket mix (emergency, tax-saving, debt funds, equity) with the saved risk profile; build only from encrypted on-device accounts, holdings and loans plus existing `VMFinance` weights; profile selector is an unsaved local what-if; loans and gold/other are context only; ranges are illustrative, not advice; writes nothing; no external calls, uploads or analytics; never show account, holding or loan names, notes, raw ids or other profile data.

## 🧭 Product direction (v61 · 2026-11-26 · shipped)
- [x] **Cash-flow health** — descriptive three-**complete**-month income/expense averages plus a **recorded** savings-rate band and volatility band, built only from encrypted on-device transactions; never fabricate partial months. Recorded-only — not advice and not a benchmark. Writes nothing, makes no external calls, uploads nothing and emits no analytics, and shows no notes, account names, raw ids, categories or other profile data.

## 🧭 Product direction (v62 · 2026-11-26 · shipped)
- [x] **Data check** — read-only, on-device record-integrity review built only from encrypted
      accounts, transactions, import batches and net-worth snapshots decrypted for the view. Fixed
      review prompts give counts only for invalid transaction fields, transactions pointing to a
      missing account, imports that did not complete, and fewer than two complete months of snapshots;
      results are capped. It never shows notes, account names, raw ids, filenames, categories, dates
      or amounts; it makes no writes, no auto-fix, no external calls, no uploads and no analytics
      events; review prompts are not advice. No backup-recency or backup-verification claim is made.

## 🧭 Product direction (v63 · 2026-11-26 · shipped)
- [x] **Backup readiness check** — decrypt-only, on-device verification of one selected encrypted backup with its passphrase **or** 24-word phrase; shows only schema version, per-store record counts and the total, plus fixed count-only review prompts. Nothing is imported, written, uploaded, logged or counted in analytics; wrong or tampered secrets, plaintext JSON and oversized files produce generic errors; inputs are cleared after each attempt. No names, notes, amounts, ids, file names, profile names, exact dates or secrets are shown, and it never claims a backup is recent (no persisted export marker).

## 🧭 Product direction (v64 · 2026-11-26 · shipped)
- [x] **Local-first typography** — self-host Inter and JetBrains Mono `.woff2` from this site's own
      origin under `assets/fonts/` with SIL OFL 1.1 notices/attribution; verified **zero third-party
      asset requests**, with no tracking/analytics, no cloud activation and no financial logic changed.
      The static host still sees ordinary page requests/IPs; no claim of zero network metadata.

## 🧭 Product direction (v65 · 2026-11-26 · shipped)
- [x] **Dashboard views** — `dashboard/index.html` gains a `#dashScreens` nav: a calm default Overview
      (net-worth hero, monthly snapshots, local alerts) plus dedicated Money, Records, Planning and Vault
      views for detail work, with a legacy "All sections" view. No new physical pages or data stores; all
      existing section ids, deep links (e.g. `#holdingsSection`) and the grouped `#dashRail` index still work,
      with view state as a URL hash (`#screen=name`) plus a per-tab session preference. Presentation only:
      no financial logic changed, no writes, no network calls, no remote analytics and no third-party assets;
      every screen stays on-device and local-only, nothing is sent anywhere, and no claim of zero network
      metadata (the v64 static-host/IP caveat still applies).

## 🧭 Product direction (v66 · 2026-11-26 · shipped)
- [x] **Overview next actions** — two deterministic local cards on Overview, selected only from account
      and valid transaction counts plus an injected cash-flow summary: add a first account, record a first
      transaction, or keep/review local cash-flow history, then always the same encrypted-backup check card.
      Links go only to the existing Records, Money and Vault sections; no new pages, stores or data reads are
      added by the cards. No names, notes, amounts, dates, categories or ids are shown, no export date or
      backup recency is claimed, and there are no writes, no network calls, no analytics and no advice or
      benchmark language. The v64 static-host/IP caveat still applies.

## 🧭 Product direction (v67 · 2026-11-26 · shipped)
- [x] **Account-only dashboard navigation** — `#dashScreens` and `#dashRail` move into a
      closed-by-default overlay on the global top nav, present only on the signed-in dashboard.
      The controls live only in global top navigation: no second navigation inside `main`. All
      section ids, hashes and deep links are unchanged, so existing links and view state still work.
      No data stores, writes, network calls, analytics or financial logic changed; keyboard/AT
      disclosure, accessibility and 390px fit are covered by E2E. The v64 static-host/IP caveat
      still applies.

## 🧭 Product direction (v68 · 2026-11-26 · shipped)
- [x] **Spend-based budget starting point** — the Monthly budget card derives a descriptive starting
      point only from the user's own last three complete calendar months of recorded, allowlisted expenses.
      It is not advice, a target or a benchmark; incomplete history stays honest with no apply affordance.
      `Use these amounts` only opens the existing budget form with prefilled values — no save, no modal write,
      no `vm:budget-changed` event until the existing Save button is used. No notes, account names, ids or
      other profile data are shown, and there are no writes on view, no external calls, no uploads and no
      analytics. The v64 static-host/IP caveat still applies.

## 🧭 Product direction (v69 · 2026-11-26 · shipped)
- [x] **Restored-page session guard** — `Lock` and delete-profile navigate with history replacement so
      an authenticated dashboard is not left in history. Protected pages blank on a persisted
      bfcache-style `pagehide` and revalidate only injected session, lock-epoch and idle facts on a
      persisted `pageshow`; a failed check stays blank and redirects to login instead of revealing
      restored content. No change to the KDF (600k new / 100k legacy), the 30-minute idle policy or the
      encrypted on-device storage model; no new plaintext secrets, network calls, uploads or analytics.
      This is not a claim of universal browser bfcache behavior or zero data in memory, and the v64
      static-host/IP caveat still applies.

## 🧭 Product direction (v70 · 2026-11-26 · shipped)
- [x] **Calculator rate validation** — blank or non-numeric rate fields now show an explicit inline
      error instead of a silent `₹0.00`/`NaN%` result. Zero is still a valid rate and valid
      calculations are unchanged; the SIP goal planner applies the same guard to its optional
      inflation rate. This is a pure, local `VMFinance.validRate()` check shared by the public
      calculators and their signed-in twins, with no new storage writes beyond normal calculator
      use, no network calls, no uploads and no analytics. The v64 static-host/IP caveat still
      applies.

## 🧭 Product direction (v71 · 2026-11-26 · shipped)
- [x] **Calendar-day record dates** — a single pure `VMCalendarDay.day()` boundary lets local records
      carry ISO timestamps while insights, budgets, cash-flow forecasts, reports, goal pacing, transaction
      check-ups, dashboard records and household merge read only their calendar day. Malformed and
      impossible dates still fail closed; the helper never shifts time zones, reads the clock, writes
      storage, calls the network or emits analytics. `assets/js/data-provider.js` and its raw `from`/`to`
      date-string filter remain out of scope in this release. The v64 static-host/IP caveat still applies.

## 🧭 Product direction (v72 · 2026-11-26 · shipped)
- [x] **Failed-delete balance rollback** — deleting a transaction first reverses its balance effect; if
      `DataProvider.deleteTransaction` fails, the dashboard restores the balance, keeps the record and shows
      an inline `#txDeleteError` explaining the restore. If the rollback save also fails, it explicitly says
      the balance could not be restored automatically instead of claiming a clean undo. State is reloaded on
      any failure so displayed balances match persisted records. No cloud sync, network calls or storage-schema
      change; the standing v64 static-host/IP caveat still applies.

## 🧭 Product direction (v73 · 2026-11-26 · shipped)
- [x] **Honest home-loan start date** — both twins drop the fabricated `2024-04-05` default. A fresh page leaves the start date empty, does not auto-run and shows no paid-EMI progress until the user supplies a date; Calculate without one says "Please select a start date." Both pages carry the visible note that the estimate assumes on-time payments and is not a record of payments. Saved plans restore unchanged. No network, store-schema or pricing change; the standing v64 static-host/IP caveat still applies.

## 🧭 Product direction (v74 · 2026-11-26 · shipped)
- [x] **Committed IndexedDB writes** — `Store.put`, `Store.delete` and `Store.clear` resolve on transaction `oncomplete` and reject on abort/error, so an aborted write no longer falsely confirms success. Reads (`get`, `getAll`, `count`) and `open` are unchanged. No data leaves the device; no storage-schema, KDF or network change; the standing v64 static-host/IP caveat still applies.

## 🧭 Product direction (v75 · 2026-11-26 · shipped)
- [x] **Honest 90-day projections** — a pure `VMCashflow.hasProjectionInputs()` gate requires at least
      one positive income and one positive expense with valid dates inside the trailing three-month window.
      Without both, the outlook shows `—`, an empty sparkline and an explicit "add income and expense" note;
      no `₹0` assumption is presented as a calculated result. Every figure still comes only from the user's
      own on-device encrypted records, and sufficient inputs keep the existing projection unchanged.
      No network, store-schema or pricing change; the standing v64 static-host/IP caveat still applies.

## 🧭 Product direction (v76 · 2026-11-26 · shipped)
- [x] **Honest PPF rate copy** — the public calculator and its signed-in twin now present the prefilled
      `7.1` figure only as an editable **assumed annual rate** ("Assumed example — edit to your own
      rate"), with an explicit note that VittiMoney supplies no current or official rate and a
      point-of-result caveat that figures are based only on the entered rate, not a current-rate
      quote or advice. The signed-in twin also gains a visible Disclaimer link. Rate validation,
      maths, local Save/restore and stored shape are unchanged. No network, store-schema or pricing
      change; the standing v64 static-host/IP caveat still applies.

## 🧭 Product direction (v77 · 2026-11-26 · shipped)
- [x] **Honest public-page copy** — the first landing CTA is the ungated `Try a calculator` link to
      `tools/index.html`, with `Create a profile` as the secondary CTA. Sample figures are explicitly
      labelled (`Sample data · Monthly snapshot`, `Sample portfolio return`, `Illustrative example`)
      and the hero states estimates are for planning, not advice. Landing, Tools and About say
      "Your calculator entries stay on this device" instead of claiming nothing you type is sent
      anywhere. Copy only: no network, store-schema, pricing or auth change; the standing v64
      static-host/IP caveat still applies.

## 🧭 Product direction (v78 · 2026-11-26 · shipped)
- [x] **Honest homepage record claim** — the landing hero says financial records stay on this device
      (encrypted) and estimates are for planning, not advice, replacing an overbroad “never leave your
      browser” claim. Copy only: no network, store-schema, pricing or auth change; the standing v64
      static-host/IP caveat still applies.

## 🔜 Next tools (marked "Soon" on the site)
- (none — all five tools live. Roadmap ideas welcome.)

## 🧰 Maintain
- [ ] Keep nav "Tools" → `tools/index.html` and "About" → `about/index.html` consistent on every new page
- [ ] New calculator = own folder + page CSS using the shared `base.css` tokens and `calculator.css` primitives