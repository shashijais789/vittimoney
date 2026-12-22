# VittiMoney

**The private money workspace.** Track accounts, transactions, budgets, goals, loans and investments in one encrypted view; run India-first FIRE, SIP, tax and loan calculators against your own numbers; compare avalanche/snowball debt payoff plans from your saved loans; explore local what-if scenarios with a fan chart; compare old vs new tax regimes with deduction headroom; check goal pace and emergency-fund runway; build custom reports with encrypted saved views; apply reviewable categorisation rules to imported statement rows; preview a household view by merging two encrypted backups in memory only; follow a 6/24-month net-worth trajectory with an honest “what changed” split; review a local transaction check-up for possible duplicate charges and stale recurring payments; check an illustrative allocation mix against your saved risk profile; see a three-month cash-flow health scorecard; review a read-only on-device data check; verify an encrypted backup locally without importing it; navigate a three-page signed-in workspace (Dashboard, Accounts, Planner) from the global top nav; and get a weekly on-device briefing, local spending alerts and a clear next action. Profiles auto-lock after 30 minutes of inactivity and a lock in one tab signs out the others.

**Local-first typography:** Inter and JetBrains Mono are self-hosted from this site's own origin, so the site makes no third-party asset requests. See the Privacy model below.

## Privacy model

- As of Nov 2026, financial records stay on your device in encrypted IndexedDB. There is no cloud copy and no server-side financial database; any future cloud feature requires a separate announcement and fresh consent.
- Profile creation and sign-in are prefilled with the default passphrase `00000000` for now (both fields remain editable). There is **no recovery phrase option** in the app today; mobile OTP sign-in is planned. New profiles use PBKDF2-HMAC-SHA256 at 600k iterations; legacy profiles at 100k still unlock. Data is AES-GCM encrypted.
- Encrypted backups include a recovery key wrapper and authenticated metadata. The passphrase restores them on another device; decoding an older backup with a recovery phrase remains supported through `DataProvider` APIs only, not through any sign-in UI.
- The dashboard has a single “Export data” action that writes one encrypted backup, generated locally. There is no plaintext export option in the UI; use the backup to move data to another device.
- Saved report views are encrypted on-device; CSV export is plaintext, requires confirmation, and is generated locally without an upload.
- Categorisation rules are literal, case-insensitive text matches saved encrypted on-device. Import suggestions are reviewable and undoable before saving; rules never sync remotely and no statement text is sent to analytics.
- **Shipped in v79 (Nov 2026): three-destination workspace** — signed-in users get exactly Dashboard (financial health first), Accounts (one page for bank, cash, cards, holdings, NPS/PPF, loans, salary, goals and imports) and Planner (one page of calculator tabs with Save and saved runs). The top nav keeps About in the footer and reduces settings/appearance/currency to one Settings dialog. Sign-in is prefilled with `00000000`, recovery-phrase prompts are gone, and the only export is one encrypted backup. Planner calculators run in isolated same-origin frames and notify the parent saved-runs list after a Save; no financial data leaves the browser.
- **Shipped in v80 (Nov 2026): honest onboarding entry** — the homepage “Create a profile” CTA now opens the create-profile form directly; visiting the login URL still opens sign-in. Existing sign-in, redirect safety and prefilled passphrase behaviour are unchanged.
- **Shipped in v81 (Nov 2026): trusted saved-run links** — imported calculator runs must use one of the six known calculators; unknown run tools render as inert, generic rows and can never become off-site links. Legitimate saved runs are unaffected.
- **Shipped in v82 (Nov 2026): faster repeat visits** — versioned CSS/JS is cache-first behind the service worker while HTML and unversioned CSS/JS stay network-revalidated, so deploys remain fresh without re-downloading every dashboard asset.
- **Shipped in v83 (Nov 2026): consistent trust footer** — Dashboard, Accounts and Planner now show the same About/Disclaimer/Privacy/Terms links and copyright line, with static and end-to-end guards against drift.
- **Shipped in v84 (Nov 2026): trust footer everywhere in the workspace** — Add, Tools and all six saved calculators now use the same four trust links and copyright line as the three primary destinations, with the guard extended to all eleven signed-in pages.
- **Shipped in v85 (Nov 2026): aligned workspace footer** — Body-level footers now wrap their content in the shared container so trust links line up with page content, and the e2e guard checks the footer is actually visible.
- **Shipped in v86 (Nov 2026): navigation where it belongs** — Dashboard, Accounts and Planner now own the submenus; the name menu contains only Profile settings, Preferences and Log out. The dashboard also opens on Overview.
- **Shipped in v87 (Nov 2026): clearer workspace navigation** — submenu labels are plainer, group headings separate calculators from planning, mobile controls are larger, and menu focus returns to the trigger instead of a hidden item.
- **Shipped in v88 (Nov 2026): reliable workspace navigation** — Planner links now land on sections that are actually visible, mobile submenus stay inside the viewport, and tab/submenu labels use the same plain wording.
- **Shipped in v89 (Nov 2026): consistent workspace labels** — Saved runs and Money snapshot read the same in the menu and on the page, and the profile control uses a clean disclosure pattern.
- **Shipped in v90 (Nov 2026): in-place investment adding** — the Investments `+` controls open an accessible overlay with the type preselected; cancelling or saving keeps the same screen and scroll position instead of navigating away.
- **Shipped in v91 (Nov 2026): reliable investment add controls** — the typed `+` controls are real buttons that open the modal instead of falling back to the standalone add page.
- **Shipped in v92 (Nov 2026): investment add modal reliability** — typed `+` controls restore focus to the refreshed row after Save, show accurate modal titles when changing type, and keep hash/scroll stable with explicit focus restore.
- **Shipped in v93 (Nov 2026): consistent section add controls** — the Accounts and Loans `+` controls open accessible in-page modals with type preselection, accurate titles, and focus kept on the same screen after close or Save.
- **Shipped in v94 (Nov 2026): add-control polish** — all three circular `+` controls share the same hover hint and a visible keyboard focus ring.
- **Shipped in v95 (Nov 2026): accurate focus feedback** — the accent outline is reserved for keyboard focus, leaving mouse hover with border/background feedback only.
- **Shipped in v96 (Nov 2026): encrypted document vault** — on-device reminders for identity, insurance, investments, property, legal and health records with expiry status, optional reference and notes, all stored encrypted like other dashboard data.
- **Shipped in v97 (Nov 2026): honest category-spike alerts** — a spending spike is flagged only when the current month is more than 2× the median of the trailing three complete months and at least ₹1,000 above it. The alerts and check-up cards now state their exact rules, and nothing leaves the device.
- **Shipped in v98 (Dec 2026): decision prompts** — Overview asks up to two question-shaped reviews: cash-buffer surplus or gap, and unused 80C room. Each card deep-links to the matching Planner calculator and discloses the exact input rows it used; names, notes and ids never reach a card.
- **Shipped in v99 (Dec 2026): UX-review fixes** — every one of the 36 independent review items is triaged in `docs/ux-triage-2026-12-04.md`. Shipped: clearer sign-in redirect reasons, a shared login footer, anonymous nav labelled Tools (signed-in nav keeps Planner), per-screen dashboard headings, a Record-transaction shortcut on the empty Overview, Settings deep links that close the dialog and open the editor, Vault Calculators linking straight to Tools, FIRE Lifestyle/SWR labels and a corpus note, a Data Check note that explains its record count, and a required marker on the home-loan First EMI field. Also fixed: page-owned cards were hidden by the shared section filter, and the Accounts/Planner page headings now stay visible.
- **Shipped in v57 (Nov 2026):** the household preview decrypts two encrypted backups locally and merges them **in memory only**. Nothing from that merge is saved, exported, uploaded or sent to analytics; file names, profile names, narration, notes and raw ids are never shown or used in dedupe keys. `DataProvider.decodeEncryptedBackup()` is a decrypt-only API: it verifies the secrets and writes nothing, and works even when no profile is unlocked. Sessions expire after 30 minutes idle and locking one tab invalidates the others.
- **Shipped in v58 (Nov 2026):** the 6-month default / optional 24-month net-worth trajectory is built **only from encrypted on-device snapshots and transactions**, decrypted in memory at view time, using an injected month (never the module's own clock). Months carried forward without a snapshot are labelled **estimated**, and **other change** is a residual — not a market return, market growth or investment gain. Nothing is uploaded or sent to analytics; account names, notes, narration and raw ids are never shown. Amounts follow the INR default via `VittiCurrency`.
- **Shipped in v59 (Nov 2026):** the transaction check-up is generated on-device from saved encrypted transactions and detected recurring series. It flags only possible duplicate charges and stale recurring payments needing review. These are review prompts, not advice; it writes nothing, uploads nothing and sends nothing to analytics, and makes no external calls. A prompt shows only category, amount, date and reason — never note, account name, raw id or other profile data — with safe in-page links only.
- **Shipped in v60 (Nov 2026):** the **Allocation check** compares an illustrative four-bucket mix (emergency, tax-saving, debt funds and equity) with the saved risk profile, built **only from encrypted on-device accounts, holdings and loans** plus the existing `VMFinance` weights. The profile selector is an **unsaved local what-if**; loans and gold/other holdings are **context only**. Ranges are illustrative, not advice. It writes nothing, makes no external calls, uploads or analytics events, and shows no account, holding or loan names, notes, raw ids or other profile data.
- **Shipped in v61 (Nov 2026):** cash-flow health is descriptive: three-**complete**-month income/expense averages plus a **recorded** savings-rate band and volatility band, built only from encrypted on-device transactions and never fabricating partial months. It is recorded-only — not advice and not a benchmark — writes nothing, makes no external calls, uploads nothing and emits no analytics events, while showing no notes, account names, raw ids, categories or other profile data.
- **Shipped in v62 (Nov 2026): Data check** — a read-only on-device record-integrity review built only
  from encrypted accounts, transactions, import batches and net-worth snapshots decrypted for the view.
  Fixed review prompts give **counts only** for invalid transaction fields, transactions pointing to a
  missing account, imports that did not complete, and fewer than two complete months of snapshots;
  results are capped. It never shows notes, account names, raw ids, filenames, categories, dates or
  amounts; it makes no writes, no auto-fix, no external calls, no uploads and no analytics events.
  Review prompts are not advice. No backup-recency or backup-verification claim is made — no persisted
  export marker exists.
- **Shipped in v63 (Nov 2026): Backup readiness check** — a decrypt-only, on-device verification of one
  selected encrypted backup with its passphrase (or, through the decrypt API only, an older 24-word phrase).
  It shows only the backup's schema version, per-store record counts and the total, plus fixed count-only
  review prompts; nothing is
  imported, written, uploaded, logged or counted in analytics. Wrong or tampered secrets, plaintext JSON
  and oversized files produce generic errors, and inputs are cleared after each attempt. No names, notes,
  amounts, ids, file names, profile names, exact dates or secrets are shown, and it never claims a backup
  is recent — there is no persisted export marker.
- **Shipped in v64 (Nov 2026): local-first typography** — Inter and JetBrains Mono are served as self-hosted `.woff2` files from this site's own origin under `assets/fonts/`, with SIL Open Font License 1.1 notices there. The site makes **zero third-party asset requests**. The static host still sees ordinary page requests and IPs in server logs, and nothing you type is sent anywhere; this is not a claim of zero network metadata.
- **Shipped in v65 (Nov 2026): dashboard views** — `dashboard/index.html` gains a `#dashScreens` nav:
  an Overview screen (net-worth hero, monthly snapshots, local alerts) plus Money (cash-flow detail,
  90-day outlook, budget, spending, cash-flow health, transaction check-up), Records (accounts, transactions,
  reports, categorisation rules, household preview), Planning (plan summary/setup, what-if, tax planner,
  goal pace, goals, loans, debt planner, investments, allocation check), Vault (saved runs, backup/data
  controls, data check, backup readiness check) and a legacy "All sections" view. No new physical pages or
  data stores: existing section ids, deep links (e.g. `#holdingsSection`) and the grouped `#dashRail` index
  still work, with view state as a URL hash (`#screen=name`) plus a per-tab session preference. Presentation
  only — no financial logic changed, no writes, no network calls, no remote analytics and no third-party
  assets; every screen stays on-device and local-only, and nothing typed is sent anywhere. The v64 static-
  host/IP caveat above still applies; this is not a claim of zero network metadata.
- **Shipped in v66 (Nov 2026): honest Overview next actions** — Overview ends with two deterministic
  local cards chosen only from saved counts: add a first account, record a first transaction, or review
  locally recorded cash-flow history, always followed by a constant "Verify an encrypted backup" card.
  Their links stay inside the dashboard's Records, Money and Vault sections. The cards show no names,
  notes, amounts, dates, categories or ids, make no export-date or backup-recency claim, and trigger no
  writes, network calls, analytics or advice/benchmark language. The v64 static-host/IP caveat still
  applies; this is not a claim of zero network metadata.
- **Shipped in v68 (Nov 2026): spend-based budget starting point** — the Monthly budget card offers a
  descriptive starting point derived only from the user's own last three **complete** calendar months of
  recorded, allowlisted expenses. It is not advice, a target or a benchmark, and shows no notes, account
  names, ids or other profile data. Prefilling the budget form saves nothing; the existing **Save** button
  is the only write. The card makes no external calls, uploads nothing and emits no analytics events. The
  v64 static-host/IP caveat still applies; this is not a claim of zero network metadata.
- **Shipped in v69 (Nov 2026): restored-page session guard** — Locking uses history replacement so an
  authenticated dashboard is not left in browser history. Protected pages blank on a persisted
  bfcache-style `pagehide` and revalidate session, lock-epoch and idle facts on a persisted `pageshow`
  before showing content; a failed check stays blank and redirects to login. The KDF (600k new / 100k
  legacy), 30-minute idle policy and encrypted on-device storage model are unchanged. No network
  calls, uploads, analytics or new plaintext secrets are introduced.
- **Shipped in v70 (Nov 2026): calculator rate validation** — blank or non-numeric rate fields now
  show an explicit inline error instead of silently rendering `₹0.00`/`NaN%`. Zero remains a valid
  rate and valid calculations are unchanged, including the SIP goal planner's optional inflation
  rate. The guard is a pure, local `VMFinance.validRate()` check shared by the public calculators
  and their signed-in twins. Nothing is uploaded or sent to analytics; the v64 static-host/IP
  caveat above still applies.
- **Shipped in v71 (Nov 2026): calendar-day dates from local records** — transactions, goals and household
  data that carry ISO timestamps are interpreted by their calendar day across spending insights, budgets,
  cash-flow forecasts, reports, goal pacing, transaction check-ups and household merge. Invalid dates are
  still rejected; the shared `VMCalendarDay.day()` check never shifts a time zone, reads the clock, uses the
  network or emits analytics. Nothing typed is uploaded; the v64 static-host/IP caveat above still applies.
- **Shipped in v72 (Nov 2026): honest balance rollback on failed deletes** — deleting a transaction still
  reverses its balance effect first. If the delete fails, the dashboard restores the balance, keeps the record
  and explains the restore in an inline alert; if the restore itself fails, it says the balance could not be
  restored automatically rather than claiming a clean undo. State reloads after any failure so shown balances
  match what is saved on the device. No cloud sync, network calls, analytics or storage-schema change; the
  v64 static-host/IP caveat above still applies.
- **Shipped in v73 (Nov 2026): honest home-loan start date** — the public and signed-in home-loan calculators no longer insert a fabricated date. A fresh page stays empty, does not auto-calculate and shows no paid-EMI progress until you enter a start date; with no date, Calculate asks you to select one. Both twins state that the estimate assumes every EMI was paid on time and is not a record of payments. Saved plans restore unchanged. No network, storage-schema or pricing change; the v64 static-host/IP caveat above still applies.
- **Shipped in v74 (Nov 2026): committed IndexedDB writes** — `Store.put`, `Store.delete` and `Store.clear` now resolve only when the IndexedDB transaction completes; an aborted or failed transaction rejects instead of falsely confirming success. Reads (`get`, `getAll`, `count`) and `open` are unchanged. No data leaves the device, and the storage schema, KDF (600k new / 100k legacy), encrypted records and network behaviour are unchanged. The standing v64 static-host/IP caveat above still applies; this is not a claim of zero network metadata.
- **Shipped in v75 (Nov 2026): honest 90-day projections** — a projection now requires at least one positive income and one positive expense with valid dates in the trailing three-month window. Until both exist, the outlook shows `—`, an empty sparkline and an explicit "add income and expense" note; no ₹0 assumption is shown as a calculated result. Every figure still comes only from your own on-device encrypted records, and sufficient inputs keep the existing projection unchanged. There is no network, store-schema or pricing change; the standing v64 static-host/IP caveat above still applies.
- **Shipped in v76 (Nov 2026): honest PPF rate copy** — the public PPF calculator and its signed-in twin now describe the prefilled `7.1` figure only as an **editable assumed annual rate**. Both say the example is yours to edit and that VittiMoney supplies no current or official rate, and results are labelled as based only on your entered rate — not a current-rate quote or advice. The signed-in twin also links to the Disclaimer. The rate itself, validation, maths and local Save/restore behaviour are unchanged; there is no network, store-schema or pricing change. The standing v64 static-host/IP caveat above still applies.
- **Shipped in v77 (Nov 2026): honest public-page copy** — the first landing CTA is an ungated
  "Try a calculator" link to Tools, with "Create a profile" as the secondary CTA. Sample figures are
  explicitly labelled and the hero says estimates are for planning, not advice. The landing, Tools
  and About pages now say your calculator entries stay on this device instead of claiming nothing
  you type is sent anywhere. This is copy only: no network, store-schema, pricing or auth change;
  the standing v64 static-host/IP caveat above still applies.
- **Shipped in v78 (Nov 2026): honest homepage record claim** — the landing hero states that
  financial records stay on this device (encrypted) and estimates are for planning, not advice,
  replacing an overbroad “never leave your browser” claim. Copy only; no network, store-schema,
  pricing or auth change; the standing v64 static-host/IP caveat above still applies.
- Analytics are opt-in, device-only and contain no personal information. No financial data or calculator entries you type are sent to VittiMoney’s servers; your static host still receives ordinary page requests and IP addresses in its logs (see Privacy model). There are no third-party scripts, trackers, analytics beacons or third-party asset requests.

## Run locally

No build step and no runtime dependencies are needed to serve the site:

```sh
python3 -m http.server 8000
```

Open <http://127.0.0.1:8000/>. Use a modern browser with Web Crypto (Chrome, Edge, Firefox or Safari). `localhost` is a secure context; opening the files directly from disk may disable the encrypted profile flows in some browsers.

Create a profile with your own passphrase. The approved manual test profile is **Shashi** / **12345678**. There is no default or prefilled passphrase, and VittiMoney cannot reset or recover a lost one — keep the encrypted backup you save yourself.

## Release gate

Install the dev dependencies once, then run the full gate:

```sh
npm install
npm test
```

`npm test` runs three checks in order:

1. `npm run test:static` — JS parsing, HTML/CSP/link checks, version consistency and `git diff --check`.
2. `npm run test:contract` — Node contract tests for the remote API adapter and server (40 tests).
3. `npm run test:e2e` — Playwright end-to-end coverage of auth, session locking, recovery, backups, decrypt-only preview and verification, import UX, dashboards, dashboard views, guided setup, net-worth trajectory, transaction check-up, allocation check, cash-flow health, data check, backup readiness check, document vault reminders, local alerts, decision prompts, debt payoff planning, what-if scenarios, tax planning, goal pacing, custom reports, categorisation rules, export safety, cross-profile data ownership, calculators, accessibility, public pages, service-worker caching and local font loading (400 tests).

Playwright defaults to one worker for deterministic artifact cleanup. Override with `VM_TEST_WORKERS` on larger runners.

## Architecture

- `index.html`, `about/`, `tools/`, `calculators/`, `dashboard/`, `login/` — public and app pages.
- `assets/css/base.css` — shared tokens, reset, nav, footer and form primitives.
- `assets/fonts/` — self-hosted Inter and JetBrains Mono WOFF2 files with SIL OFL 1.1 notices; no font CDN is contacted.
- `assets/js/store.js` — IndexedDB wrapper; records are `{ id, profileId, iv, ct }` and only `id`/`profileId` are queryable.
- `assets/js/crypto.js` — versioned key derivation, AES-GCM encryption and recovery-phrase helpers kept for backup decoding only.
- `assets/js/auth.js` / `data-provider.js` — profile/session lifecycle (idle timeout and cross-tab lock) and the only API UI code should call; `decodeEncryptedBackup()` is read-only.
- `assets/js/household-merge.js` / `dashboard-household.js` — pure in-memory merge of two decrypted backups and a decrypt-only dashboard preview that renders aggregates only, never records or identifiers.
- `assets/js/net-worth-trajectory.js` — clock-free 6/24-month history math from encrypted snapshots and transactions, with estimated carried months and an explicitly labelled residual; the dashboard keeps a 6M default and INR formatting.
- `assets/js/transaction-checkup.js` / `dashboard-checkup.js` — injected-date duplicate and stale-recurring review math plus a read-only renderer that shows only category, amount, date and reason, never notes, account names, raw ids or profile data.
- `assets/js/allocation-check.js` / `dashboard-allocation.js` — illustrative bucket-range math from encrypted records and a read-only renderer with an unsaved profile selector; loans and unclassified holdings stay context only.
- `assets/js/cashflow-health.js` / `dashboard-cashflow-health.js` — injected-date math for three complete months of recorded income/expense averages, savings-rate and volatility bands, plus a read-only renderer that shows no notes, account names, raw ids or categories.
- `assets/js/data-check.js` / `dashboard-data-check.js` — count-only, on-device record-integrity review from encrypted accounts, transactions, import batches and snapshots, with a read-only renderer that never shows record content.
- `assets/js/backup-check.js` / `dashboard-backup-check.js` — decrypt-only summary of an encrypted backup's schema and per-store counts; the renderer verifies with `decodeEncryptedBackup()` and never imports, writes or shows record content.
- `assets/js/alerts.js` / `dashboard-alerts.js` — pure on-device alert rules (including median-based category spikes) and their dashboard renderer.
- `assets/js/decision-prompts.js` / `dashboard-decisions.js` — pure selection of up to two review questions from existing runway/tax results, plus the Overview renderer that discloses each prompt's input rows.
- `assets/js/debt-planner.js` / `dashboard-debt.js` — pure payoff scenarios and their dashboard renderer.
- `assets/js/scenario-simulator.js` / `dashboard-scenario.js` — pure what-if projections and their accessible fan-chart renderer.
- `assets/js/tax-planner.js` / `dashboard-tax.js` — pure old-vs-new regime comparison and deduction-utilisation renderer, reusing `VMFinance.tax()`.
- `assets/js/goal-pace.js` / `dashboard-pace.js` — clock-free goal pacing and bank/cash-only runway engine with an unsaved local what-if renderer.
- `assets/js/report-builder.js` / `dashboard-reports.js` — pure report filtering/grouping/CSV encoding and an encrypted saved-view renderer.
- `assets/js/category-rules.js` / `dashboard-rules.js` — pure literal text matching and an encrypted, local-only rule manager; suggestions are applied in the import preview only after review.
- `manifest.webmanifest` / `assets/icon-*.png` — installable PWA identity with local SVG and PNG icons; no external icon or script requests.
- `sw.js` — network-first (revalidated with `no-cache`) for HTML, webmanifest and unversioned CSS/JS; cache-first for versioned `?v=` CSS/JS, images and fonts. Bump `CACHE_NAME` and every `?v=` reference together whenever a cacheable asset changes.

Product decisions and roadmap live in `PLAN-product-strategy.md`, `PLAN-mobile-sync.md`, `PLAN-mobile-google-postgres.md` and `TODO.md`. The remote API foundation and `db/analytics.sql` are inert drafts; they are not used by the deployed site.

## Deployment

Static hosting from the repository root (GitHub Pages). `CNAME` contains `vittimoney.com`. There is no build step. Push only when explicitly authorized; local work should stay local until then.
