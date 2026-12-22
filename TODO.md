# VittiMoney — TODO

## ✅ Resolved (macOS permission lock)
ACL lock blocked unlink/rename on old `index.html`, `calculators/home-loan/index.html`, `assets/favicon.svg`. Fixed by write-over (`cp index.new.html index.html`) since TCC allowed truncate+write; then removed the `.new.html` staging files and `assets/favicon.svg`.

## 🚀 Launch
- [ ] Commit locally; push to `origin` (shashijais789/vittimoney) only when explicitly authorized
- [ ] GitHub Pages: Settings → Pages → Deploy from branch `main`, root `/`
- [ ] DNS for `vittimoney.com`: A records → 185.199.108.153 / 109 / 110 / 111 (or CNAME `www` → `shashijais789.github.io`)
- [ ] After deploy: verify `https://vittimoney.com/` serves the landing page and all pages resolve
- [ ] Verify OG previews on WhatsApp/Twitter (og:image only works once live on the domain)

## 🗺️ UX implementation plan (5 Dec 2026)
- [ ] Master plan: `docs/implementation-plan-2026-12-05.md` — all 36 findings from `docs/ux-review-2026-12-03.md` and all 56 findings from `docs/ux-review-2026-12-05.md` mapped to v100–v103, with files, acceptance criteria and tests.
- [ ] v100 focus: privacy/login copy truth, Overview summary (one net worth + real KPIs + narrative), guided setup progress, estimated vs recorded labels, promoted safe-to-spend, passphrase strength, save semantics (implemented in the working tree).
- [ ] v101: Money-screen restructure, Planning dependency chain, Planner iframe auto-resize and record hand-off, alert badge, Vault/import cleanup, Records ergonomics.
  W8 (Money restructure), W9 (Planning dependencies + one-home split for Planner/Planning), W10 (Planner iframe sizing, saved-run hand-off, opt-in snapshot prefill, canonical tool names), W11 (nav alert badge), W12 (imports on Records, one Data health card, vault shortcuts) and W13 (account filter, collapsed filters, 20-row default, rules nudge, report presets, INR-only suffixes, explained Apply redirect) are implemented in the working tree.
- [ ] v102: one home per concern (Accounts/Records/Vault/Planner), menu grouping, one screen model. W15 (one global footer planning note, one expandable "Why am I seeing this?" per card, dismissible decision prompts) is implemented in the working tree; W14 awaits the B4 decision.
- [ ] v103: interaction polish — home CTA and hero caption, goal ↔ transaction link, Add-page type chooser, one Settings entry with a dirty-close guard, shared `VMModal.confirm` instead of native dialogs (with a typed-name gate for account deletion), tools filtering above 8 tools. All implemented in the working tree; login profile naming awaits B5.
- [ ] Owner decisions pending: recovery phrase (B1), change/delete passphrase UI (B2), privacy/login wording (B3), records/vault IA (B4), locked-profile naming (B5).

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
- [x] Local in-app alerts for budget pressure, low balance, median-based category spikes and off-pace goals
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

## 🧭 Product direction (v79–v94 · shipped)
- [x] Three-destination signed-in workspace (Dashboard, Accounts, Planner) with consistent nav, trust footer, Settings dialog, and Overview as the default landing.
- [x] Public/default passphrase `00000000` and removal of in-app recovery/deletion UI (final product sign-off still pending).
- [x] Trusted saved-run links, faster repeat visits via versioned cache-first assets, and trust-footer parity on every signed-in page.
- [x] In-place Investments/Accounts/Loans `+` overlays with type preselection, exact hash/scroll preservation, and focus return after close or Save.
- [x] Independent UX/security reviews: modal flow scored 10/10 in scope; security review of auth/session/crypto/backup/import found no concrete defects.

## 🧭 Product direction (v95–v96 · shipped)
- [x] Keyboard-only focus feedback polish and roadmap history synced through v94.
- [x] Local encrypted document vault with expiry status, reminder window, encrypted reference/notes, and no file uploads or network calls.

## 🧭 Product direction (v97 · shipped)
- [x] Honest category-spike alerts: more than 2× the median of the trailing three complete months and at least ₹1,000 above it, with the rule stated in the card disclosure.
- [x] Expanded transaction check-up disclosure for the 7-day duplicate window, recurring exclusion and 14-day stale rule. No new engine, schema change, upload or analytics event.

## 🧭 Product direction (v98 · shipped)
- [x] Decision prompts: up to two question-shaped review cards on Overview for a cash-buffer surplus or gap and unused 80C room, each with a Planner deep link and its exact input rows disclosed.
- [x] Pure selection layer over existing runway and tax results. No duplicate math, schema change, upload, analytics event or advice language; names, notes and ids never reach a prompt.

## 🧭 Product direction (v99 · shipped)
- [x] Independent UX review triaged end to end in `docs/ux-triage-2026-12-04.md` — every one of 36 items has a fix, keep, defer or owner-sign-off decision.
- [x] Sign-in redirect reasons, shared login footer, anonymous nav labelled Tools, per-screen dashboard headings, Record-transaction shortcut, Settings deep links that open the editor, Vault Calculators linking to Tools.
- [x] FIRE Lifestyle/SWR labels and corpus note, Data Check record-count note, required marker on the home-loan First EMI field.
- [x] Fixed the shared section filter hiding page-owned content, so the Accounts and Planner page headings stay visible inside the container.
- [x] Full release gate green at v99: static checks, 355 Playwright tests.

## 🧭 Product direction (v100 · in progress, uncommitted working tree)
- [x] **Save semantics (#23)** — anonymous Save is labelled "Save inputs", signed-in Save "Save run"; a Reset control appears only when inputs are stored and clears them; a reload that restores inputs now says so. Shared in `assets/js/calculator-runs.js`, mirrored on all 12 calculator pages; gate `tests/e2e/calculator-save-semantics.spec.js`.
- [x] **Privacy/login copy tells the truth (W1)** — removed every stale `00000000` prefill claim (privacy, disclaimer), dropped the unverified mobile-OTP and recovery-promise sentences, and both create and unlock now state that the passphrase encrypts the data and cannot be reset. Gate: `public-pages.spec.js` + `auth.spec.js` (36 passed).
- [x] **Passphrase strength + consequence (W6)** — the create screen now shows a client-side length/character-class strength band with an `aria-live` text label (colour is never the only cue). Advisory only: it never blocks what the data layer accepts and never stores or sends the secret. Gate: `tests/e2e/passphrase-strength.spec.js` (2) + `auth.spec.js`.
- [x] **Overview summary (W2)** — one net-worth figure in the hero; the KPI strip now shows four distinct signals (savings rate, active EMIs, portfolio return, FIRE progress) with an `aria-live` narrative line. Gate: `overview-summary.spec.js` + `dashboard-layout.spec.js` + `signed-in-pages.spec.js`.
- [x] **Guided first run + setup progress (W3)** — the money snapshot opens inline when none exists; Overview shows a four-step checklist derived from real records; passive account/transaction/goal empty states now open the existing forms; "Next on your dashboard" is dismissible with a local preference. Gate: `setup-progress.spec.js`.
- [x] **Estimated vs recorded, honest first-month history (W4)** — monthly figures are labelled Estimated or Recorded; a single month shows a "History starts this month" note instead of a fake chart and hides the period toggles. Gate: `overview-summary.spec.js` + `networth-trajectory.spec.js`.
- [x] **Safe to spend this week (W5)** — Money opens with a compact "This week" card above alerts that reuses the 90-day outlook's safe-to-spend and recurring commitments. Gate: `money-screen.spec.js`.
- [ ] Full v100 plan: `docs/implementation-plan-2026-12-05.md`.

## 🧭 Product direction (v100 · fast capture)
- [x] **Quick add** — one line (`250 swiggy`, `+85000 salary`, `1.2k petrol yesterday hdfc`) fills type, amount, category, account and date; edited fields win; Enter saves and stays open for the next one; repeat chips for frequent entries. Category order: the user's rules → their own history → built-in merchant hints.
- [x] **Paste bank / card / UPI SMS** — on-device parsing of common Indian formats; OTPs, reminders, failed payments and balance-only messages are skipped with a reason; likely duplicates start unticked; message text is cleared after reading and never stored (only amount, date, merchant, category, account).
- [x] One write path (`VMTxWriter`) for the dashboard form and Quick add. Entry points: nav `+`, floating `+` on phones, `n`, Ctrl/Cmd+K, `#quick-add`, Add page, Transactions header, PWA shortcut. Gate: `quick-parse` unit suite + `tests/e2e/quick-add.spec.js`.
- [x] v103: Android/installed-app **share target** — shared SMS text is POSTed to a path only the service worker answers, held in its memory under a random one-time token (10 min) and claimed by Quick add over a message channel; it never reaches the network, a URL or storage. Through a login detour the token waits in this tab's sessionStorage, never in `?redirect=`.
- [x] v104: **SMS backup file** in Quick add → Paste SMS: an Android SMS-backup `.xml` export is read on the device (received messages only, up to 5,000 / 25 MB); each message's received day is used when the text has none; skipped messages are shown as counts only; the file is not uploaded or kept (`VMQuickParse.parseMessages`).
- [x] v103: **Undo** after a typed save or an SMS batch (reverses balances, then deletes).
- [x] v103: more SMS formats — card "thank you for using … ending", merchant after "on", ATM `Info:`, wallet "Paid … to X from", card refunds, VPA senders.

## 🧭 Product direction (v101 · month in review)
- [x] **Month in review** on Overview — the last complete month as a story from the user's own records: recorded income/spending and savings rate, net-worth change between two saved months with the unexplained residual labelled "other change" (never returns), spending vs the previous 1–3 months, top two categories, over-budget categories, and one next step (budget, spending, rules or goal pace). "Mark reviewed" collapses it until the next month and stores only the month, encrypted. Gate: `progress-narrative` unit suite + `tests/e2e/month-in-review.spec.js`.

## 🧭 Product direction (v102 · focus)
- [x] **Progressive disclosure** — Planning shows snapshot, goal pace, goals, loans and investments; the five occasional tools sit in one closed "Planning tools (5)" group. Money's 90-day outlook moves into "More on Money". Every section id and deep link still works (a link into a closed group opens it), "All sections" opens all groups, and only a person's own toggle is remembered per tab. Gate: `tests/e2e/focus-groups.spec.js`.

## 🧪 Flake fixed (v103)
- [x] `section-add-overlays.spec.js` scroll-drift flake (also present at baseline, ~1 in 10 under load): `dashboard-screens.js` toggled `element.hidden`, which un-hid self-hiding empty blocks (e.g. `#reviewBudgetEcho`) until their module re-hid them, shifting the page. Screens now use their own `[data-screen-off]` attribute; 60/60 under 8 workers.
- [x] Dialogs now close back to the trigger's on-screen position (content added above while a dialog is open, such as a new alert, no longer leaves the person 250px off). The overlay specs assert that visual invariant on the screen that owns each section: 70/70 under 8 workers.
- [x] v105: "All sections" view too — the account/loan save handlers pinned the old pixel offset after close and `scroll-behavior:smooth` animated the restore over the correction. Those pins are gone; `VMModal` restores instantly and holds the trigger's on-screen place for up to 1.5 s while the save re-renders (released on any wheel/touch/key/mouse input). 170/170 dialog runs under 8 workers.

## 📱 Phone pass (v106)
- [x] Audit of every dashboard screen at 390/320px: no horizontal overflow, clean console; standalone small targets (brand at 320px, account menu, setup-step "Add", empty-state and data-check actions) raised to the WCAG 2.5.8 24px minimum.

## 📄 Statement import (v107)
- [x] Real Indian export layouts: `dd/mm/yy`, `2 Nov 2026`, `02-Nov-2026`, `02.11.2026`, `Nov 2, 2026`, trailing times; HDFC "Withdrawal Amt./Deposit Amt./Chq./Ref.No.", ICICI "(INR )" headers, SBI tab exports, `********` separator rows.
- [x] Automatic date order is inferred per file only when its dates agree (a day above 12, none contradicting); an all-ambiguous file still asks.
- [x] Files without a balance column are accepted at lower confidence (always "Review required"); a separate Dr/Cr column sets direction.
- [x] v108: column-mapping step for CSV layouts detection does not recognise (header row + column pickers; always "Review required").

## 🧭 Navigation and structure (v109)
- [x] One nav row: **Home · Money · Accounts · Plan** + Quick add + profile menu (Documents & backup, Calculators, Settings, Log out). Removed: the Dashboard/Accounts/Planner dropdowns (which cross-linked each other's sections), the second row of screen tabs, the public Tools link when signed in.
- [x] Phones: the same four links become a bottom tab bar (48px targets, icons + labels); the Quick add button floats above it.
- [x] One home per section: the separate Accounts page (4,767px, a copy of Records + Plan + Vault) and the My tools hub now forward to the dashboard screen / Calculators, keeping `#section` deep links.
- [x] Plan summary moved from Home to Plan; Calculators is a Plan action; the Vault's stray Calculators link removed; "Monthly review" on Money renamed "Cash flow & spending" (it clashed with Home's "Month in review").
- [x] v110: "Income & tax" merged into the Money snapshot (one card: income, expenses, est. tax, left after tax & EMIs, DOB + one line for ruleset and savings rate); the FIRE plan card stands alone. Once anything is invested, empty investment types fold behind "Add another type (N)".

## 💸 Money screen (v111)
- [x] 3-month trend: each month is one compact row (month · income · expenses · net) instead of a 110px panel.
- [x] Attention area: one heading ("Needs attention") over two cards (Alerts, Transaction check-up) instead of three stacked headings; `#checkupSection` is the card itself.

## 🔐 Sign-in (deferred by owner decision, 22 Dec 2026)
- [ ] Owner plans to replace the passphrase with Google login. Recovery-phrase display, change-passphrase and delete-profile UI (B1/B2) wait for that design. Design chosen 22 Dec 2026, build later: **Google + device passkey** — Google is identity only; a passkey (Face ID / fingerprint / device PIN, WebAuthn PRF) unwraps the on-device data key; a recovery phrase shown once at signup is the backup. Keeps strategy §7 (Google is never the data key) and nothing leaves the browser.

## 🔜 Next tools (marked "Soon" on the site)
- (none — all five tools live. Roadmap ideas welcome.)

## 🧰 Maintain
- [ ] Keep nav "Tools" → `tools/index.html` and "About" → `about/index.html` consistent on every new page
- [ ] New calculator = own folder + page CSS using the shared `base.css` tokens and `calculator.css` primitives