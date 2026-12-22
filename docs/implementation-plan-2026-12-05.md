# VittiMoney — Consolidated UX Implementation Plan

**Date:** 5 December 2026
**Owner:** Product
**Status:** Planning complete; W1–W13, W15 and all unblocked v103 items implemented and tested in the uncommitted working tree (v99 RC). W14 and the owner-blocked B1–B5 remain (v103 login naming = B5).
**Sources**

| Source | What it contains |
|---|---|
| `docs/ux-review-2026-12-03.md` | 36 findings across every page, reviewed at 888px with one test profile |
| `docs/ux-triage-2026-12-04.md` | Fix / keep / defer / owner-blocked decision for all 36 findings |
| `docs/ux-review-2026-12-05.md` | End-to-end UX + finance review: 56 findings (H, L, O, M, P, R, V, A, PL, X) |
| `PLAN-product-strategy.md`, `TODO.md`, `README.md` | Shipped history and product constraints |

This plan does not replace the reviews. It turns them into an ordered, testable backlog and
records what is already done so the same work is not planned twice.

---

## 1. Verified baseline (5 December 2026)

Checked in the current working tree, not copied from release notes.

| Fact | Evidence |
|---|---|
| Latest documented release is **v99** | `README.md`, `TODO.md` |
| The default passphrase prefill **has been removed** | `assets/js/login.js` has no `value="00000000"`; `#newPass`/`#unlockPass` are empty with placeholders |
| Privacy copy still says the fields are prefilled with `00000000` | `privacy.html:62` and `privacy.html:71` |
| Dashboard tab strip shows 5 screens (Overview, Money, Planning, Records, Vault) | `dashboard/index.html:29-37` |
| "All sections" still exists programmatically but has no tab | `dashboard-screens.js` `SCREENS` includes `all`; `#dashScreens` has no `all` button |
| `planSummary` is mapped to Overview; `alertsSection` to Money | `dashboard-screens.js` `SCREEN_BY_ID` |
| Money snapshot (`planSetup`) is mapped to Planning but is force-shared with Accounts | `dashboard-sections-init.js` `shared = ['planSetup']` |
| Planner embeds a fixed iframe with no auto-resize | `dashboard/planner/index.html:50`; no `ResizeObserver`/`postMessage` height logic |
| Money snapshot is collapsed even when unset | `dashboard-plan.js` — "assumptions card is always collapsed" |
| No passphrase strength meter or encryption-key warning | `assets/js/login.js` contains neither |
| "Safe to spend this week" sits inside the 90-day outlook section | `dashboard-sections.js:417-429` |
| Native `confirm()` is still used for destructive actions | 12 call sites in `assets/js/*.js` (dashboard, budget, holdings, records, reports, rules, vault, privacy) |
| New #23 slice is implemented and green | `tests/e2e/calculator-save-semantics.spec.js` — 3 passed |

### 1.1 Baseline gates

| Gate | Result on 5 Dec |
|---|---|
| `npm run test:static` | **OK** — 171 JS files parsed, 56 HTML checked, `git diff --check` clean |
| `tests/e2e/calculator-save-semantics.spec.js` | **3 passed** |
| Full `npm test` before repairs | **FAILED** — 329 passed, 29 failed, exit 1 (5.7m). Two root causes, both from the concurrent 5 Dec batch, diagnosed and repaired below |
| Full `npm test` after repairs (final) | **PASS** — **358 passed, 0 failed, exit 0** (5.0m): static + contract + 358 Playwright tests |

### 1.1.1 The 29 full-suite failures (diagnosed, not guessed)

| Root cause | Tests affected | Evidence | Repair |
|---|---|---|---|
| **Sticky tab strip covered the main nav.** `#dashScreens` is a second `<nav>` and inherits `position:sticky; top:0; z-index:20`. Once the page scrolls it parks at the same point as the main nav, so `.brand`, the Dashboard link and the Dashboard menu button are "partially obscured" — an axe `target-size` (WCAG 2.2 AA) failure. | 28 (accessibility, debt-planner, goal-pace, reports, rules-ui, scenario-simulator, tax-planner) | `elementFromPoint` at the brand centre returns a tab button at `scrollY=200` | Make the strip `position: static` so it stops inheriting the generic `nav` sticky rule. (A first attempt parked it at `top: calc(var(--nav-height) + 1px)`, which fixed the overlap but disturbed scroll anchoring and broke two `section-add-overlays` scroll-preservation tests; static is the correct fix.) |
| **Stale prefill test.** `auth.spec.js:23` still asserted `00000000` in both passphrase fields, but the concurrent batch removed the prefill. | 1 (auth) | `#unlockPass` and `#newPass` render empty with placeholders | Rewrite to assert empty fields, placeholders, editable inputs and no recovery toggle — the W1 truth |
| **Submenu fade read as low contrast.** The `vmNavIn` keyframe animated `opacity` 0→1; axe blends the group-label text toward the panel mid-animation and reports 2.61:1. | 1 (nav-submenus at 390px) | `color-contrast` on `.nav-submenu-group-label` | Remove opacity from the keyframe; keep the transform slide |
| **Stale Dashboard-submenu expectations.** The 5 Dec simplification replaced the in-nav rail with five screen links, but the spec still expected `.nav-submenu--dashboard`, `#dashScreens` and `#dashRail` inside the menu. | 2 (nav-submenus) | `#navMenuDashboard` contains five `#screen=` links | Assert the five Views links and their hrefs |
| **Obsolete `openNavMenu` before on-page tabs.** Specs opened the nav Dashboard menu and then clicked `#dashScreens`; with correct stacking the open menu covers the tab. | 2 (dashboard-screens axe/mobile) | clicks on `#dashScreens` intercepted by the submenu | Remove the redundant menu opens; the tab strip is on the page |

### 1.2 Baseline defects already repaired while preparing this plan

1. **Calculator mirrors drifted.** Adding `resetBtn` to `calculators/*/index.html` without the
   `dashboard/tools/*/index.html` mirrors failed the static id-parity check. All six mirrors now
   carry the same control.
2. **`showAllScreens` asserted a removed tab.** The helper waited for
   `#dashScreens button[data-screen="all"]`, but the current strip intentionally shows five
   screens. The helper now asserts `VMScreens.current() === 'all'`, which matches its own
   documented intent and unblocks the 52 specs that call `createProfile`.
3. **Two stale `dashboard-screens` expectations.** Alerts moved to Money and the visible strip
   dropped the "All" tab in the concurrent 5 Dec batch, but the spec still expected alerts on
   Overview and clicked the removed tab. The spec now asserts alerts on Money, reaches the legacy
   all-sections view through its supported hash, and verifies `VMScreens.current()`. The hidden
   `#dashRail` is no longer a visible affordance, so the legacy deep-link test navigates by hash.
4. **The 29 full-suite failures** in §1.1.1 — nav sticky overlap, submenu fade contrast, stale
   prefill and submenu expectations, obsolete menu opens. Repaired, then verified:
   `dashboard-screens` **8 passed**, `nav-submenus` **9 passed**, and the earlier focused set
   **31 passed**.
5. **Focused regression set after repairs.** `calculator-save-semantics`, `nav-settings`,
   `dashboard-screens`, `signed-in-pages` and `ux-review-fixes`: **31 passed**.

### 1.3 Working-tree risk

`git status` shows ~115 modified/untracked files, including a concurrent batch (security fixes,
tab-strip change, screen moves) that is not committed. No commit or push happens without explicit
owner authorization. Treat the current tree as the planning baseline, not a release candidate.

---

## 2. Rules every release must follow

From `AGENTS.md` and prior product decisions:

- No network calls, no analytics events, no plaintext export. Everything stays encrypted on-device.
- Use `DataProvider.*` only; never touch IndexedDB stores directly from UI code.
- INR default; stored money stays INR even when display currency changes.
- Relative links only; brand is exactly "VittiMoney"; tokens from `base.css`; no hardcoded hex.
- One `<h1>` per rendered page; icon-only controls get `aria-label`; Lighthouse accessibility 100.
- Avoid new engines and new math where an existing computed value can be reused. Prefer a pure
  presentation/selection layer over duplicating finance logic.
- Bump `CACHE_NAME` and every `?v=` together when versioned assets change.
- Obtain an independent review for each release and keep the full Playwright gate green.

---

## 3. Release train

| Release | Theme | Review items | Why this order |
|---|---|---|---|
| **v100** | Trust, first run, truthful numbers | P1 + L1/L2 + 12-03 #5/#17/#18/#23 | Every session is affected; copy is currently wrong |
| **v101** | Money screen and planning usefulness | P2 + O2/O5/O6/O8 + M-series + PL1/PL3 + V2/V4/V5 + R-series | Users who review or plan money hit these next |
| **v102** | Information architecture | A1/A2/A3, #30/#31/#33/#36, PL2, P8/P9/V3, X4 | Structural; needs its own release and test migration |
| **v103** | Interaction polish | #13/#15/#25/#26/#35, H1/H2, O6, X6/X7 | High effort per user-visible gain; safe to follow IA |
| **Blocked** | Credential and recovery decisions | 12-03 #1/#2/#3, 12-05 L3/L4, #29 (part) | Needs explicit owner sign-off before any code |

Each release ends with: static gate → focused specs → full `npm test` → rendered QA
(light/dark × 1280/390) → docs sync → independent review → owner authorization.

---

## 4. v100 — Trust, first run, truthful numbers

Goal: a new user immediately understands what the product is, what the numbers mean, what to do
next, and what protects their data. No structural IA change.

**Prerequisite already met.** §1.1.1 repairs the nav/tab-strip accessibility regression and the
stale prefill/submenu tests, so v100 starts from a green full suite rather than inheriting 29
failures. The sticky-tab-strip fix must land with the v100 batch because it decides whether the
Lighthouse accessibility-100 gate can pass at all.

### W1 — Privacy and login copy tell the truth (12-03 #5, 12-05 L2)

**Problem.** The prefill was removed, but `privacy.html` still says fields are prefilled with
`00000000`. The login screen never says the passphrase is an encryption key that cannot be
recovered. Privacy is the page users read to decide whether to trust the product.

**Change**

- `privacy.html`: delete both prefilled-passphrase sentences; state that the user sets the
  passphrase, it is never stored, and losing it means losing access.
- `login/index.html` + `assets/js/login.js`: add a short, visible warning on create/unlock:
  "This passphrase encrypts your data. VittiMoney cannot reset it."
- Do not reintroduce recovery UI. Keep the current "there is no recovery phrase option" fact only
  if the owner confirms it in B1; otherwise make the sentence neutral ("keep your own encrypted
  backup").
- Keep the mobile-OTP sentence only if it is still a real plan; otherwise remove it.

**Files:** `privacy.html`, `login/index.html`, `assets/js/login.js`, `assets/css/app.css`
**Acceptance:** no page claims a prefilled credential; create + unlock both state the encryption
consequence; no recovery promise; copy passes `public-pages` assertions.
**Tests:** extend `tests/e2e/public-pages.spec.js`; the stale `auth.spec.js` prefill assertion is
already rewritten to assert empty fields + placeholders + no recovery toggle (§1.1.1).
**Risk:** low code risk, owner/legal wording risk. Ship the factual removal first; leave
recovery wording for B1.

### W2 — Overview becomes a summary, not a duplicate (12-05 O1, O4, O7, X2)

**Problem.** Net worth is shown twice (hero + first KPI). The KPI strip spends a slot on a
repeated number. There is no one-sentence read of the user's position.

**Change**

- Remove the Net worth KPI chip; keep the hero.
- Rebuild the strip from values already computed so no new finance math is added:
  Savings rate (cash-flow health), Active EMIs (loans), Portfolio return (holdings), FIRE progress %
  (plan/pace). Where a value is unavailable, show an honest empty label, not `0`.
- Add one narrative line above the strip, generated from existing values, e.g.
  "You're saving 23% · FIRE in 14 years at this pace". If inputs are missing, say what is missing.
- Every headline number carries a delta or a "good/on track" context, not only an amount.
- Keep the exact-inputs disclosure pattern; the narrative must not become advice.

**Files:** `assets/js/dashboard-sections.js` (markup), `assets/js/dashboard-overview.js`,
`assets/js/dashboard-screens.js` (mapping if the strip moves), `assets/css/app.css`
**Acceptance:** exactly one net-worth figure in Overview; four non-duplicate KPIs; narrative
renders with/without data; no new network calls; values agree with their source cards.
**Tests:** `tests/e2e/dashboard-layout.spec.js`, `tests/e2e/overview-next.spec.js`, new
`tests/e2e/overview-summary.spec.js` asserting chip labels, one net-worth occurrence and the
narrative sentence in both empty and populated states.

**Status (2026-12-07):** implemented. `overview-summary.spec.js` (3) plus
`dashboard-layout.spec.js` and `signed-in-pages.spec.js` pass; static gate OK. FIRE and savings
figures reuse `VMFinance`/`VMCashflowHealth` with the same goal inputs as the plan card.

### W3 — Guided first run and setup progress (12-05 P1, X1, X3, O5, PL3)

**Problem.** The money snapshot — the input that unlocks Scenario, Tax, Pace and Allocation — is
collapsed by default. Dependent tools show empty states with no route back to setup. Empty states
are passive. There is no sense of progress.

**Change**

- Expand `planSetup` automatically when no snapshot exists; keep it collapsed once saved.
- Add a compact 4-step checklist for new users: add an account → record a transaction → complete
  the money snapshot → set a goal. Derive state from existing `DataProvider` lists.
- Every passive empty state gets a direct action ("Add your first account") that opens the existing
  modal/page, not a dead anchor.
- Hide "Next on your dashboard" cards once all steps are complete, or make the block dismissible
  with a local preference.
- In the Planner, when setup is incomplete, show the same setup CTA instead of stacked empty tools.
- No schema change; store dismissal in existing `settings` if needed.

**Files:** `assets/js/dashboard-plan.js`, `assets/js/dashboard-sections.js`,
`assets/js/dashboard-screens.js`, `assets/js/overview-next.js`, `dashboard/planner/index.html`,
`assets/css/app.css`
**Acceptance:** fresh profile sees the snapshot editor open; completing it collapses it; checklist
ticks from real records; each empty state has a working action; nothing blocks an existing user.
**Tests:** new `tests/e2e/setup-progress.spec.js` (fresh, partial, complete profiles); update
`dashboard-layout.spec.js` and `nav-settings.spec.js` where heading/step text changes.

**Status (2026-12-07):** implemented. `setup-progress.spec.js` (3) passes; empty account, transaction
and goal states open the existing forms; "Next on your dashboard" is dismissible via a session-local
preference. Static gate OK.

### W4 — Estimated vs recorded, and honest first-month history (12-05 O3, 12-03 #17, #18)

**Problem.** The monthly snapshot card mixes baseline projections with recorded data. The net-worth
card previously said "No baseline" with a dot chart; range toggles do nothing until two points exist.

**Change**

- Label each figure as **Estimated** (baseline/onboarding, no transactions) or **Recorded**
  (transactions/snapshots). One label per figure, not a paragraph.
- Replace the chart with "History starts this month" until at least two monthly points exist;
  hide 6M/24M until they can change the chart.
- Keep the baseline explanation but state it once, next to the label.

**Files:** `assets/js/dashboard-sections.js`, `assets/js/dashboard-overview.js`,
`assets/js/net-worth-trajectory.js`
**Acceptance:** no figure is unlabelled; empty profile shows no dead toggle; populated profile keeps
current chart behaviour; wording agrees across Overview and Money.
**Tests:** `tests/e2e/networth-trajectory.spec.js`, `overview-next.spec.js`, new assertions in
`overview-summary.spec.js`.

**Status (2026-12-07):** implemented. Monthly figures carry an Estimated/Recorded label; a single
month shows "History starts this month" and hides the chart, change figures and period toggles.
`networth-trajectory.spec.js` and `overview-summary.spec.js` pass.

### W5 — Promote "Safe to spend this week" (12-05 M3, M5)

**Problem.** The most actionable number is buried mid-page inside the 90-day outlook. Recurring
commitments are hidden inside the same section.

**Change**

- Add a compact "This week" card at the top of Money (above alerts), using the existing
  safe-to-spend and recurring-commitments values. Keep the 90-day detail section below.
- Optionally surface the same safe-to-spend figure as one Overview KPI if W2 has room; do not
  duplicate the full card.
- No calculation changes: reuse `cashflow-forecast.js` outputs.

**Files:** `assets/js/dashboard-sections.js`, `assets/js/dashboard-cashflow.js`,
`assets/js/dashboard-screens.js`
**Acceptance:** safe-to-spend is visible without scrolling on a 900px desktop and within the first
section on mobile; the underlying number matches the outlook card.
**Tests:** `tests/e2e/cashflow-dashboard.spec.js`, `cashflow-honesty.spec.js`, new
`tests/e2e/money-screen.spec.js`.

**Status (2026-12-07):** implemented. Money opens with a "This week" card above alerts; its
safe-to-spend text equals `#outlookSafe` and recurring commitments reuse detected series. Empty
inputs stay honest ("—" plus what to add). `money-screen.spec.js` (2) passes.

### W6 — Passphrase strength and consequence (12-05 L1, L2)

**Problem.** There is no strength feedback and no warning that the passphrase is the only key.

**Change**

- Add a client-side strength meter on create (length + character-class heuristic; no network, no
  storage). Announce the band through `aria-live`, not colour alone.
- Block only what the data layer already blocks (minimum length); never silently lower the rule.
- Pair the meter with the W1 warning sentence; do not add recovery or OTP UI.

**Files:** `assets/js/login.js`, `login/index.html`, `assets/css/app.css`
**Acceptance:** meter updates as the user types; accessible label; weak passphrase still allowed if
the current policy allows it, but clearly labelled; no secret is written anywhere.
**Tests:** new `tests/e2e/passphrase-strength.spec.js`; extend `auth.spec.js`.

### W7 — Save semantics (#23) — implemented in the working tree

**Problem.** Save meant "write inputs to this browser" when signed out and "store an encrypted run"
when signed in, with the same label and no way to clear saved inputs.

**Implemented**

- Anonymous Save is labelled **Save inputs**; signed-in Save is labelled **Save run**.
- A **Reset** control appears only when inputs are stored; it clears that calculator's key and
  reloads defaults, with a "Started fresh with the default inputs" status.
- A reload that restores stored inputs now says so and points at Reset.
- Mirrored `dashboard/tools/*` pages carry the same control, so the static id-parity check stays
  green.

**Files:** `assets/js/calculator-runs.js`, `calculators/*/index.html`,
`dashboard/tools/*/index.html`, `tests/e2e/calculator-save-semantics.spec.js`
**Evidence:** `3 passed` on the focused spec; static gate OK.
**Remaining for v100:** an independent rendered check that the Reset control does not crowd mobile
calculator toolbars. Docs (README/TODO/PLAN) and the test count (369) are synced as of 2026-12-07.

### v100 exit criteria

- [x] All W1–W7 items shipped with focused tests.
- [x] `npm run test:static` OK.
- [x] Full `npm test` green (369 passed, 0 failed, exit 0, 2026-12-07).
- [ ] Rendered QA: light/dark × 1280/390, console clean, no horizontal overflow, one visible `h1`.
- [ ] Lighthouse accessibility 100 on Overview, Money, login, privacy.
- [ ] Owner approves privacy/login copy (B3).
- [ ] Docs synced; separate owner authorization before commit. (Docs synced 2026-12-07; commit still unauthorized.)

---

## 5. v101 — Money and planning usefulness

### W8 — Restructure the Money screen (12-05 M1, M2, M4, M5, M6, M7, M8, O2, O8)

- Remove the net-worth detail card from Money (duplicate of the Overview hero).
- Order by finance priority: safe-to-spend → budget vs actual → 3-month trend → alerts.
- Merge Cash-flow health + Spending insights into one "Monthly review" section; keep one set of
  labels and one empty state.
- Make Budget and Spending cross-reference: over-budget categories echo in the review card.
- Group Alerts + Transaction check-up as "Things needing attention".
- Replace the static "Review a goal" link with the user's real goal, or remove the link.
- Move "Desired vs actual" from Overview `planSummary` to Planning.
- Add a one-line freshness indicator ("Based on records through 3 Dec").
- Hide decision prompts under the same attention block or make them dismissible.

**Files:** `assets/js/dashboard-sections.js`, `assets/js/dashboard-screens.js`,
`assets/js/dashboard-cashflow-health.js`, `assets/js/dashboard-insights.js`,
`assets/js/dashboard-budget.js`, `assets/js/decision-prompts.js`
**Tests:** `cashflow-dashboard`, `budget-baseline`, `decision-prompts`, new `money-screen.spec.js`.

**Status (2026-12-08):** implemented. Money reads This week → Budget vs actual → Monthly review →
Things needing attention → 90-day outlook, and the duplicate net-worth card is gone. Monthly review
merges cash-flow health with spending insights and echoes over-budget categories; Alerts and the
Transaction check-up sit under one attention heading; "Desired vs actual" moved to Planning
(`#planGapCard`); freshness reads "Based on records through <date>" from the latest transaction. The
W8 regression set (42) passes, including `ux-review-fixes.spec.js`, whose FIRE corpus note now
asserts against `#planGapCard`.

### W9 — Planning dependencies and value (12-05 P2, P3, P4, P5, P6, P8, P9, V3, PL2, A3)

- Show a dependency chain: complete snapshot → scenario/tax/pace/allocation; each empty state links
  to the snapshot editor.
- Give the Planning screen a visible order (setup → plan → protect → grow), not nine equal cards.
- Pin the FIRE goal in Goals, sourced from `planSummary`/goal data.
- Make Loans feed the Debt planner automatically; one loan list, one payoff view.
- Allocation shows rupee gaps ("Top up equity by ₹1.2L") alongside percentages.
- Move Household preview from Records to Planning.
- Move Saved calculator runs from Vault to Planning.
- Decide page ownership: the Planner page and the Planning screen must not render the same stack.
  Recommendation: Planner owns calculator runs; Planning screen owns the plan summary and setup.
- Remove the force-shared money snapshot from Accounts once W14 decides the records owner.

**Files:** `dashboard-sections.js`, `dashboard-plan.js`, `dashboard-pace.js`,
`dashboard-debt.js`, `dashboard-allocation.js`, `dashboard-records.js`,
`dashboard-household.js`, `account-tools.js`, `dashboard-screens.js`, `planner-tabs.js`
**Tests:** `goal-pace`, `debt-planner`, `allocation-check`, `household`, `signed-in-pages`.

**Status (2026-12-08):** implemented. Planning opens with a "Start with your money snapshot" card
(`#planDependency`) that explains the shared dependency and opens the one editor; the Scenario, Tax,
Pace and Allocation empty states carry the same "Set up now" action, and
`window.VMPlanSetup { open, hasSnapshot }` is the single hand-off. Allocation names the rupee gap
("Trim by ₹65,000") derived from the engine's `classifiedTotal` and target band, so no new finance
math. Household preview moved from Records to Planning; the FIRE goal stays pinned in Goals and the
Debt planner already reads saved loans.

Page ownership for PL2 is now enforced: the **Planner page owns the calculator workspace and saved
runs** (`#myToolsSection`), while the **Dashboard Planning screen owns the plan summary, setup and
tool sections** and never repeats saved runs. The rail drops "Saved runs" and the Plan submenu points
tool links at the Planning screen, so no section renders on both surfaces. Reopening the snapshot
editor from a dependent tool no longer renders a form without Cancel. New
`planning-dependencies.spec.js` (4) plus the W9 focused set (96) pass; static gate OK. Full
`npm test` on 2026-12-08: **376 passed**, exit 0.

### W10 — Planner workflow (12-05 PL1, 12-03 #12, 12-05 X6)

- Auto-resize the calculator iframe from the embedded document's height via `postMessage` +
  `ResizeObserver` (no fixed 760px frame, no nested scroll trap in the Planner).
- After Save in an embedded calculator, offer a record hand-off (loan: open the add page prefilled from the run; SIP goal: open the goal form prefilled via `sessionStorage`) that writes nothing until the user saves.
- Pre-fill Planner calculator inputs from the money snapshot where schemas match (income→tax annual gross, age+expenses→FIRE) when `?prefill=1` and the user has no stored inputs; values stay editable and are announced as prefill. Plain signed-in `/dashboard/tools/*` pages are not auto-prefilled.
- Keep the six tools' names identical across public Tools, Planner tabs and dashboard links (done in W10).

**Files:** `dashboard/planner/index.html`, `assets/js/planner-tabs.js`, `assets/css/planner.css`, `assets/js/calculator-runs.js`, `assets/js/embed-mode.js`, `assets/js/account-add.js`, `assets/js/dashboard-records.js`, `assets/js/account-tools.js`
**Tests:** `planner-embed.spec.js`; `signed-in-pages`, `account-tools`, `decision-prompts` (src regex).

**Status (2026-12-08):** implemented in the working tree. W10 focused specs pass.

**Status (2026-12-12):** verification confirmed — `npm run test:static` is green and full `npm test` passes (40/40 node tests, 400/400 Playwright tests, exit 0). README has no hard-coded test-count figure to sync; the release gate is the authoritative evidence.

### W11 — Alert badge in navigation (12-05 X5)

- Add an unread count to the Dashboard/Planner nav item derived from the existing alerts engine.
- Badge is text, not colour-only; `aria-label` says "3 alerts need attention".
- Do not mark items read automatically; reuse the existing dismiss state.

**Files:** `assets/js/app.js`, `assets/js/dashboard-alerts.js`, `assets/css/base.css`
**Tests:** `alerts.spec.js`, `nav-settings.spec.js`.

**Status (2026-12-09):** implemented. `app.js` puts `#navAlertBadge` beside the Dashboard link
(outside the anchor, so the nav label stays exactly "Dashboard"); `dashboard-alerts.js` now computes
and publishes the count on Accounts and Planner too, even though those pages do not render the alert
list. The badge is a real number (capped at "99+"), hidden when clear or when the count cannot be
calculated, and the link's `aria-label` spells out "Dashboard, N alerts need attention". Nothing is
auto-dismissed: the badge is a live count, not a read marker. `alerts.spec.js` covers the clear and
busy states plus the Accounts page and a 390px overflow check; `alerts` (4), `accessibility` (13),
`nav-settings`, `nav-submenus` and `signed-in-pages` pass.

### W12 — Vault and import (12-05 V2, V4, V5)

- Move Statement import and Encrypted import to Records (they create transactions).
- Merge Data check + Backup check into one "Data health" card.
- Add attachment shortcuts from Loans, Goals and Holdings to the relevant vault entry.
- Keep Vault focused on documents + backups.

**Files:** `dashboard-sections.js`, `dashboard-screens.js`, `dashboard-document-vault.js`,
`dashboard-data-check.js`, `dashboard-backup-check.js`, `dashboard-records.js`
**Tests:** `document-vault`, `data-check`, `backup-check`, `import-ux`.

**Status (2026-12-09):** implemented. A new Records "Import records" card owns statement import
(`#importStatementBtn`, same reviewed modal) and encrypted backup restore, both tagged to the Records
screen; the Vault keeps documents, export, plaintext import and the health card. Data check and
Backup readiness now sit as two panels inside one `Data health` card with a single heading and
disclosure, while the old `#dataCheckSection` / `#backupCheckSection` anchors still resolve. Goals,
Loans and Investments each gained a "Docs" shortcut to `#documentVaultSection`. New
`vault-import-ia.spec.js` (3) plus `data-check`, `backup-check`, `document-vault`, `import-ux`,
`statement-import`, `overview-next`, `dashboard-screens`, `signed-in-pages`, `accessibility`,
`data-integrity` and `nav-submenus` pass (78 in the focused run).

### W13 — Records ergonomics (12-05 R1–R4, 12-03 #21, #22, #24)

- Account rows get "View transactions" that filters the transaction list to that account (**R1**).
- Surface categorisation rules when the first uncategorised transactions appear (**R2**).
- Add preset report templates (monthly spend, category trend, account statement) before the empty
  filter form (**R3**).
- Show 20 transactions by default and collapse the filter toolbar behind a "Filters" header (**R4**).
- Dedupe repeated empty states/headings/buttons at render time.
- Force `₹` on stored-money fields even when display currency changes (or convert visibly; do not
  apply a foreign symbol to an unconverted INR value).
- Signed-out "Apply to my plan" explains why it is disabled/redirects; never a silent jump.

**Files:** `assets/js/dashboard.js`, `dashboard-records.js`, `dashboard-rules.js`,
`dashboard-reports.js`, `dashboard-plan.js`, `calculator-runs.js`
**Tests:** `dashboard-crud`, `rules-ui`, `reports`, `data-integrity`, `account-tools`.

**Status (2026-12-09):** implemented. The transaction list now shows 20 rows by default (`TX_LIMIT`
8 → 20) and its toolbar lives in a `<details id="txFilters">` "Filters" header that auto-opens when
a filter is active. A new `#txAccountFilter` plus per-account `Transactions` buttons filter the list
to one account, scroll to it and move focus to the list. `#txRulesNudge` appears when uncategorised
transactions exist and no rules are saved, linking to `#rulesSection`. Report presets ("This month's
spend", "Category trend (90 days)", "Account statement") prefill the filter form without writing
anything. Stored-money suffixes stay `₹` in account-add, goal/loan, plan setup, budget, holdings and
onboarding even when the display currency changes; only calculator inputs follow the selector. A
signed-out "Apply to my plan" now announces why it redirects (`title`, `aria-description` and the
status region) before going to `login?reason=apply`. New `records-ergonomics.spec.js` (6) covers all
of this, and `dashboard-crud`, `rules-ui`, `rules-import`, `reports`, `reports-storage`,
`data-integrity`, `account-tools`, `accessibility`, `dashboard-screens`, `signed-in-pages`,
`calculator-save-semantics` and `ux-review-fixes` pass (108 in the focused run).

### v101 exit criteria

Same gates as v100, plus a rendered pass on Money and Planning at 390px, and confirmation that no
duplicated section appears on both Planner and Planning.

**Status (2026-12-08):** W8–W9 implemented. The duplication gate is covered by
`planning-dependencies.spec.js` ("Planning owns plan detail and household preview; the Planner owns
saved runs"), which asserts every plan section is hidden on the Planner page and saved runs are
hidden on the Planning screen.

**Status (2026-12-12):** W10–W13 are implemented in the working tree (see per-item status notes).
`npm run test:static` is green and the full `npm test` release gate passes (40/40 node tests,
400/400 Playwright tests, exit 0) on 2026-12-12. Still open before v101 can be called released:
rendered QA at 1280/390 in both themes and Lighthouse accessibility 100 on changed screens.

---

## 6. v102 — Information architecture (one home per concern)

**Problem.** Accounts duplicates Records; Vault mixes four concerns; Planner and Planning duplicate;
the menu mixes screens, pages and tools. The 12-04 triage deferred these because they need their own
release. This is that release.

### W14 — Decide and enforce one home per section

Recommended model to approve (owner decision B4):

| Concern | Home |
|---|---|
| Net worth, snapshots, alerts, decision prompts | Overview / Money screens |
| Accounts, transactions, reports, rules, household | Accounts page (renamed "Records") **or** the Dashboard Records screen — pick one |
| Goals, loans, investments, scenario, tax, pace, allocation, debt | Planning screen |
| Calculator runs + calculator iframe | Planner page |
| Documents, backups, data health | Vault |
| Statement import | Records |
| Settings, appearance, currency, profile | Settings dialog |

Concrete changes:

- Rename `dashboard/accounts/` heading to "Records" (or "My data") and remove the duplicate
  Dashboard Records screen, or keep the screen and turn Accounts into a filtered view. Do not ship
  both with the same sections.
- Remove `planSetup` from Accounts' shared list once the snapshot lives only on Planning.
- Rename Vault to "Data & backups" if documents stay; otherwise split documents from backups.
- Group the Dashboard menu into Screens / Pages / Tools; retire "All sections" from visible
  navigation or label it "Legacy view".
- Define one screen model (title, menu label, description, URL) and render nav + headings from it
  (#36).
- Update `dashboard-sections-init.js` group ownership and keep the page-owned header fix.

**Files:** `dashboard/accounts/index.html`, `dashboard/planner/index.html`, `dashboard/index.html`,
`assets/js/dashboard-sections-init.js`, `dashboard-screens.js`, `app.js`, `base.css`
**Tests:** heavy migration of `signed-in-pages`, `nav-settings`, `nav-submenus`,
`dashboard-screens`, `ux-review-fixes`; add `ia-ownership.spec.js` asserting each section id appears
on exactly one page/screen.
**Risk:** high. Do it behind one release, update tests in the same change, and never leave two
sources of truth mid-flight.

### W15 — Disclosure noise (12-05 X4, O6, 12-03 #32)

- One global "planning estimate, not financial advice" note in the footer.
- Keep a single expandable "Why this card?" control per card; delete repeated paragraphs.
- Decision prompts move to the attention area or become dismissible with local state.

**Files:** `dashboard-sections.js`, `decision-prompts.js`, `base.css`, footer includes
**Tests:** `decision-prompts`, `accessibility`.

**Status (2026-12-10):** implemented. Every signed-in footer now carries one global note —
"Estimates are for planning, not financial advice." — in a `.foot-note` line, and the repeated
"not financial advice / not advice" sentences were removed from the per-card disclosure paragraphs
while each card keeps a single expandable "Why am I seeing this?" control. The decision prompts stay
in the attention block and are now dismissible per tab: each card has a "Dismiss this question"
button backed by `sessionStorage` (`vm_decision_dismissed`), focus moves to the next question (or the
status line) after dismissal, and no record is written. The prompt "Show the inputs" copy no longer
repeats the disclaimer, and the pace hint drops its duplicate line. `decision-prompts` (now 6,
including dismissal and the global footer note) plus `alerts`, `allocation-check`, `cashflow-health`,
`data-check`, `goal-pace`, `transaction-checkup`, `public-pages`, `tax-planner` and
`signed-in-pages` pass.

---

## 7. v103 — Interaction polish and deferred items

| Item | ID | Change | Files | Tests |
|---|---|---|---|---|
| Home CTA | 12-05 H1 | Primary CTA invites the product ("See your money picture"), calculator remains secondary | `index.html` | `public-pages` |
| Hero mock | 12-05 H2 | One caption explaining what the ₹ figure represents | `index.html` | `public-pages` |
| Goal ↔ transaction | 12-05 X7 | Mark a transaction "towards this goal"; encrypted link only | `dashboard.js`, `dashboard-records.js`, `store` (existing fields) | `data-integrity`, `goal-pace` |
| Add page | 12-03 #13 | Replace "Unknown item" with a type chooser or delete the orphan page | `dashboard/add/index.html`, `account-add.js` | `section-add-overlays` |
| Settings split | 12-03 #15 | One "Settings" entry, or split identity vs display preferences | `app.js` | `nav-settings` |
| Native dialogs | 12-03 #25 | Replace `confirm()` with the shared `VMModal`; typed confirmation for accounts | 12 files listed in §1 | `dashboard-crud`, `delete-rollback`, `rules-ui`, `reports-storage`, `document-vault` |
| Settings dirty state | 12-03 #26 | One primary Save; warn on Close when dirty | `app.js` | `nav-settings` |
| Tools filtering | 12-03 #35 | Category chips/search only when the catalogue exceeds 8 tools | `tools/index.html`, `tools.css` | `public-pages` |
| Login profile naming | 12-03 #29 | Needs a design decision: show the profile name without decrypting data (e.g. store a plaintext display label explicitly, with consent) | `login.js`, `store.js` | `auth` |

**Status (2026-12-12):** every v103 row above except login profile naming (owner-blocked as B5) is
implemented in the working tree.

- **Home CTA / hero mock** — the hero's primary action is "See your money picture" into the product
  and the calculator stays secondary; one caption ("Illustrative monthly surplus in this sample — not
  live data.") explains the ₹ figure.
- **Goal ↔ transaction** — the transaction form has an optional "Towards goal" select fed from the
  decrypted goals list; the chosen `goalId` is stored inside the encrypted transaction record (no new
  store, no plaintext), rows show "→ goal name", clearing the select removes the link, and a link to a
  deleted goal renders nothing instead of a broken label.
- **Add page** — `/dashboard/add/index.html` with no (or an unknown) `type` now shows a grouped type
  chooser and hides the empty form, replacing the "Unknown item" dead end.
- **Native dialogs** — `VMModal.confirm({...})` replaces every `window.confirm()` (all 13 call sites);
  the dialog keeps the wording, starts focus on Cancel for destructive prompts, resolves true only on
  accept, and account deletion adds a typed-name gate (`requireText`) because it cascades that
  account's transactions. `modal.js?v=101` is loaded on every page that can reach a prompt.
- **Settings split / dirty state** — the account menu has one "Settings" entry (Settings / Log out);
  the dialog groups Display and Profile, keeps one primary Save (disabled until the name changes), and
  asks "Discard your unsaved profile name change?" (inline, Keep editing focused) on Close, Escape or
  backdrop. Closing resets the draft so reopening never shows a stale edit.
- **Tools filtering** — chips and search stay hidden until the catalogue exceeds 8 tools.

New/updated tests: `confirm-dialog` (new, pins the primitive incl. typed gate), `dashboard-crud`
(account delete typed gate), `goal-pace` (goal link + encrypted-only record), `section-add-overlays`
(type chooser), `nav-settings` (single entry, disabled Save, discard guard), `accessibility` (axe
audits of the typed confirm, Settings, the discard warning and the add chooser), `public-pages`
(insights delete confirm), `calendar-day` (CSV export confirm), `nav-submenus`,
`ux-review-fixes`, `document-vault`, `delete-rollback`, `rules-ui`, `reports`, `account-tools`.

**Verification (2026-12-12):** `npm run test:static` is green (181 JS files parsed, 56 HTML files
checked). The rendered matrix ran outside the repo over 18 pages — every public page, the five
calculators, login, 404 and the workspace screens (Overview, Accounts, Planner, Add) — at 1280×900
and 390×844 in both themes (72 renders): one visible `<h1>` per page, heading inset inside the card
edge, no horizontal overflow, no console/page errors and no off-origin requests. The full Playwright
suite result is recorded in the release evidence during sign-off.

---

## 8. Owner-blocked (do not implement without sign-off)

| ID | Decision needed | Why blocked | If approved |
|---|---|---|---|
| B1 — 12-03 #2, 12-05 L3/L4 | Recovery phrase: show at creation with confirmation, or keep it removed? | Two reviews disagree with the earlier "remove recovery UI" decision | Add creation-time phrase + "I saved it" confirmation + login recovery entry, or update copy to state the trade-off permanently |
| B2 — 12-03 #3 | Change passphrase + delete profile UI | Same credential contract as B1; data layer exists | Settings flows with current-passphrase confirmation and typed delete confirmation |
| B3 — 12-03 #1/#5 | Final privacy/login wording, especially the now-removed default passphrase and recovery/mobile-OTP sentences | Legal/trust copy; factual removal still needs owner review | Ship W1 copy as drafted |
| B4 — 12-05 A1/A2, V1 | IA: rename Accounts, choose one Records home, split Vault | Structural and test-heavy; affects the whole signed-in model | Execute W14 as scoped |
| B5 — 12-03 #29 | Whether a locked profile may show a plaintext display name | Privacy trade-off: name would no longer be encrypted | Decide storage + consent model before UI |

Nothing in this section should be coded speculatively.

---

## 9. Traceability matrix

Every finding from both reviews has exactly one disposition.

### 9.1 Review 2026-12-03 (36 findings)

| # | Disposition |
|---|---|
| 1 | Prefill removed in tree; privacy copy fixed in **W1**; policy sign-off **B3** |
| 2 | **B1** (owner-blocked) |
| 3 | **B2** (owner-blocked) |
| 4 | Shipped v99 |
| 5 | **W1** + **B3** |
| 6 | Shipped v99 |
| 7 | Shipped v99 |
| 8 | Shipped v99; refined by **W2** |
| 9 | Shipped v99 |
| 10 | Shipped v99 |
| 11 | Shipped v99 |
| 12 | **W10** |
| 13 | **v103** |
| 14 | Shipped v99 |
| 15 | **v103** |
| 16 | **W14** / **W10** naming |
| 17 | **W4** |
| 18 | **W4** |
| 19 | **W9** |
| 20 | Shipped v99 note; verify counts in **W12** |
| 21 | **W13** |
| 22 | **W13** |
| 23 | **W7** — implemented, focused spec green |
| 24 | **W13** |
| 25 | **v103** |
| 26 | **v103** |
| 27 | Shipped v99 |
| 28 | Shipped v99 |
| 29 | **B5** then **v103** |
| 30 | **W14** |
| 31 | **W14** |
| 32 | **W15** |
| 33 | Partially shipped (5-screen menu); finished in **W14** |
| 34 | Keep as-is (prior decision) |
| 35 | **v103**, conditional on catalogue growth |
| 36 | **W14** |

### 9.2 Review 2026-12-05 (56 findings)

| Group | Items | Disposition |
|---|---|---|
| Home | H1, H2 | v103 |
| Login | L1, L2 | **W6**, **W1** |
| Login | L3, L4 | **B1** |
| Overview | O1, O4, O7, X2 | **W2** |
| Overview | O3 | **W4** |
| Overview | O2, O5, O6, O8 | **W8**, **W3**, **W15** |
| Money | M1, M2, M4, M6, M7, M8 | **W8** |
| Money | M3, M5 | **W5** |
| Planning | P1, P3, P2 | **W3**, **W9** |
| Planning | P4, P5, P6, P8, P9 | **W9** |
| Planning | P7 | **W9** |
| Records | R1–R4 | **W13** |
| Vault | V1, V4, V5 | **W12**, **W14** |
| Vault | V2 | **W12** |
| Vault | V3 | **W9** |
| Accounts | A1, A2, A3 | **W14** (**B4**) |
| Planner | PL1 | **W10** |
| Planner | PL2 | **W14** |
| Planner | PL3 | **W3** |
| Cross-cutting | X1, X3 | **W3** |
| Cross-cutting | X4 | **W15** |
| Cross-cutting | X5 | **W11** |
| Cross-cutting | X6 | **W10** |
| Cross-cutting | X7 | v103 |

---

## 10. Verification plan for every release

1. `npm run test:static` — parses every JS file, checks every HTML file and id parity.
2. Focused Playwright specs for the changed behavior, run first.
3. Full `npm test` with one worker (deterministic artifact cleanup).
4. Rendered matrix, produced with a throwaway script outside the repo:
   - 1280×900 and 390×844, light and dark.
   - one visible `<h1>`, heading inset matches cards, no horizontal overflow.
   - console/page errors empty; no off-origin requests.
   - keyboard focus ring visible; hidden injected sections not focusable.
   - contrast ≥ 4.5:1 for normal text.
5. Lighthouse accessibility 100 on any page whose markup changes.
6. Independent review (UX + QA) before sign-off.
7. Docs synced (`README`, `TODO`, `PLAN-product-strategy`, relevant review/triage docs).
8. Owner authorization before any commit; never push from the agent session.

### Current harness note

`tests/e2e/helpers.js` `showAllScreens()` now asserts `VMScreens.current() === 'all'` because the
visible tab strip intentionally has five screens. If W14 restores an "All" tab, update the helper to
assert the button again; otherwise keep the state assertion and add a test that the strip shows
exactly Overview/Money/Planning/Records/Vault.

---

## 11. Open questions for the owner

1. **B1** Recovery phrase: show once with confirmation, or keep removed? This decides L3/L4 and #2.
2. **B2** Change-passphrase + delete-profile UI: approve now or keep data-layer-only?
3. **B3** Approve the W1 privacy/login copy, including deletion of the `00000000` sentences and the
   mobile-OTP sentence.
4. **B4** IA: rename Accounts to "Records"/"My data" and keep one records home; rename or split Vault.
5. **B5** May a locked profile show a plaintext display name, or must the name stay encrypted?
6. **Release authorization:** commit the current ~115-file working tree only after an independent
   review; confirm whether the new v100 save-semantics slice ships with it or as its own commit.

Until these are answered, v100 work (W1–W7) is the safe, unblocked set.
