# PLAN — Net-worth-first dashboard, real investments, and signed-in tools

> **Status: IMPLEMENTED.** Workstreams A–D are in the working tree; the release gate
> was bumped to cache version **v41** for the change.
> Prepared 2026-11-25 against HEAD `1f913ef` (cache version **v40**).
> Decisions from the user: **separate signed-in pages** for tools; **actionable** saved runs;
> net worth overall first, then monthly snapshots; money snapshot de-emphasised;
> investments shown as real per-type rows with `+` add flows (IndMoney-style).

---

## 0. Evidence base (verified against the code, not assumptions)

| Constraint / current state | Evidence |
|---|---|
| Static multi-page site, no build step, strict CSP, no inline scripts | `AGENTS.md:4-6`; `dashboard/index.html:5` (`script-src 'self'`, `connect-src 'self'`); all scripts external (`dashboard/index.html` script block). |
| Relative links only; must work from `file://` and domain root | `AGENTS.md:11`; `app.js:8-25` derives `VM_BASE` from its own `<script src>`. |
| Local-first encrypted records; UI calls only `DataProvider.*` | `crypto.js` (PBKDF2 → AES-GCM), `data-provider.js:100-113,216-235`, `store.js:25-32`, `app.js:51`. |
| Cache/static gate must stay in sync | `sw.js:8` `vittimoney-v40`; `scripts/check-static.js` `EXPECTED_VERSION = 40` plus the new `sw.js` `?v=` gate. |
| Dashboard is the only auth-gated page | `dashboard/index.html:2` has `data-requires-auth="true"`; `app.js:154-161` redirects only for that attribute. No calculator page has it. |
| First chart today is a net-worth sparkline, but it is labelled "Monthly snapshot" | `dashboard/index.html:55-80` (`#overviewSpark` at `:65-74`); `dashboard-overview.js` overwrites its aria-label to "Net worth over the last six months" but the visible copy at `:59-60` still says "Monthly snapshot". |
| Money snapshot is a full always-open setup form near the top | `dashboard/index.html:106-146` (`#planSetup`, `#planSetupForm`, three inputs). |
| "Illustrative investment ladder" is a projection, not owned money | `dashboard/index.html:184-190` (`#planAllocation`); rendered by `dashboard-plan.js:195-199,272-286`. |
| Investments already have a typed store and add form | `dashboard-holdings.js:9-21` (9 types: equity, debt, elss, epf, ppf, nps, gold, cash, other); `dashboard/index.html:592-672` (`#holdingsSection`, `#holdingForm`, `#addHoldingBtn`). |
| Saved runs are hidden inside the plan summary and have **no actions** | `dashboard/index.html:192-198` (`#savedRunsSection` inside `#planSummary`, which starts `display:none` at `:149`); `dashboard-plan.js:288-309` renders plain rows, max 6, raw slugs. |
| Run save/apply bridge already exists | `calculator-runs.js:34-48` (`saveRun`), `:63-179` (`applyToPlan` supports only `fire-number`, `income-tax`, `sip-goal`), `:181-211` (`attachApply` redirects signed-out users). |
| Runs facade has no single-record read | `data-provider.js:40-43` exposes only `listRuns/saveRun/deleteRun`. |
| Six public calculators, all ungated | `tools/index.html:58-169`; `calculators/{home-loan,other-loan,income-tax,sip-goal,ppf,fire-number}/index.html`. Only the last three load `calculator-runs.js`. |
| Calculator pages already load all account primitives | e.g. `calculators/fire-number/index.html:248-259` loads `store.js`, `crypto.js`, `auth.js`, `data-provider.js`, `app.js`, `calculator-runs.js`, then `calculators/fire-number/app.js`. |
| Sticky rail order is hard-coded | `dashboard-nav.js:8-28` (`overviewSection`, `planSetup`, `cashflowSection`, …). |

**Conclusion:** no IndexedDB schema change is needed. Net-worth history is already recorded monthly by
`dashboard-overview.js`; investments already have a typed `holdings` store; runs already have a save/apply
bridge. The work is information architecture, focused add pages, two small facade methods, and tests.

---

## 1. Product scope

### 1.1 Target dashboard shape (top to bottom)

1. **Net worth (overall) — topmost chart.** Big current net worth, delta, and the existing six-month
   net-worth SVG chart as the first chart on the page.
2. **Monthly snapshots.** The current-month income / expenses / savings / EMI figures as a compact
   secondary strip directly under net worth (reuse `#overviewSaved`, `#overviewInvested`, `#overviewEmi`,
   and the KPI strip; no new data source).
3. **Investments.** Real per-type rows with amounts and `+` buttons — **not** an illustrative ladder.
4. **Money snapshot (assumptions).** Collapsed edit-only control, no longer a prominent first-run form.
5. Plan / income / FIRE, cash flow, budget, insights, accounts, transactions, goals, loans.
6. **My tools + saved runs**, backup/data actions.

### 1.2 Explicit non-goals for this phase

- No server, sync, cloud account, or external tracking.
- No new investment products beyond the 9 existing `holdings` types.
- No market data, live prices, or auto-fetched valuations.
- No changes to the public Tools page or public calculator behaviour (they stay public and anonymous).
- No redesign of the FIRE/tax math. Projections stay labelled as projections where they remain.

---

## 2. Workstream A — Net worth first, monthly snapshots second

**Files:** `dashboard/index.html`, `assets/js/dashboard-overview.js`, `assets/css/app.css`,
`assets/js/dashboard-nav.js`.

1. Rework `#overviewSection` (`dashboard/index.html:55-103`):
   - Visible label becomes **"Net worth"**; subtitle states the history window and that values are local.
   - Keep `#overviewNetWorth`, `#overviewDelta`, and `#overviewSpark` as the hero. The sparkline is the
     topmost chart; update its static `aria-label` at `:65` to match the JS-overwritten copy.
   - Move the monthly figures into a secondary labelled block ("Monthly snapshots") below the hero,
     using the existing `#overviewSaved` / `#overviewInvested` / `#overviewEmi` and `#overviewKpis` nodes.
   - Keep **every existing id**; move DOM nodes only, so `dashboard-overview.js` needs no selector changes.
2. Keep the numeric "Net worth" card in `#cashflowSection` (`:202-244`) as the detailed assets −
   liabilities view, and retitle its section "Net worth detail" so the rail does not show two competing
   "Net worth" links.
3. Update `dashboard-nav.js:8-28` so the first group is `Net worth` → `Monthly snapshots`, and Investments
   is a first-class group entry (see Workstream B).
4. CSS: add a `.snapshot-strip` layout with existing tokens only (`var(--bg)`, `var(--panel)`,
   `var(--text-muted)`, `var(--accent)`); no hardcoded hex, no new font.

## 3. Workstream B — Real Investments section (IndMoney-style rows)

**Files:** `dashboard/index.html`, `assets/js/dashboard-holdings.js`, `assets/css/app.css`.

1. Remove the "Illustrative investment ladder" card (`dashboard/index.html:184-190`) and its renderer
   calls in `dashboard-plan.js:195-199,272-286`. If a projection is still useful, keep it inside the FIRE
   card explicitly named "Projection" — but it must not sit in the Investments area.
2. Rebuild `#holdingsSection` (`dashboard/index.html:592-629`) as a **row per investment type** using the
   existing `TYPES` array from `dashboard-holdings.js:9-21`:
   - One row: type icon/label, aggregated `invested`, aggregated `current value`, gain, and a `+` button
     with `aria-label="Add <type>"`. Empty types show **₹0** (not hidden).
   - Rows are ordered by current value descending, with uninvested types at the bottom in the fixed
     `TYPES` order; no chart is required above the rows.
   - Aggregation is derived in memory from `DataProvider.listHoldings()` grouped by `type` — no new store,
     no new encrypted field.
   - Clicking `+` opens the signed-in add page for that type (Workstream C), e.g.
     `add/index.html?type=ppf` (home loan uses `?type=home-loan`).
3. Keep the detailed holding list and add/edit form (`dashboard/index.html:630-672`) below the rows for
   inline management; the `+ Add holding` button stays as the general entry point.
4. Keep PPF/EPF statement import on this section (`#importHoldingsBtn`, `:596`) unchanged.

## 4. Workstream C — Signed-in tools and focused add pages (separate views)

**Files (new):** `dashboard/tools/index.html`, `dashboard/tools/<tool>/index.html` ×6,
`dashboard/add/index.html`, `assets/js/account-tools.js`, `assets/js/account-add.js`.
**Files (edit):** `dashboard/index.html`, `assets/js/app.js`, `assets/js/calculator-runs.js`,
`assets/js/data-provider.js`, `dashboard-nav.js`, `tools/index.html` (one cross-link only).

### 4.1 Structure

| View | URL | Auth | Purpose |
|---|---|---|---|
| My tools hub | `dashboard/tools/index.html` | Yes (`data-requires-auth="true"`) | Same six cards as public Tools, signed-in, with account context and link to saved runs. |
| Tool page ×6 | `dashboard/tools/<tool>/index.html` | Yes | Signed-in calculator; reuses `calculators/<tool>/app.js`. |
| Add page | `dashboard/add/index.html?type=<key>` | Yes | Focused "add one item" view: home loan, other loan, bank account, or any of the 9 investment types. |
| Public Tools | `tools/index.html` | No | Unchanged. One small link "Using a profile? Open My tools" → `dashboard/tools/index.html`. |

- All new pages derive asset paths from `VM_BASE` / explicit `../` prefixes; relative links only.
- Each calculator account page is a copy of its public counterpart with adjusted relative paths,
  `data-requires-auth="true"`, account-aware nav, and **no duplicated JS** — it loads the existing
  `calculators/<tool>/app.js` by relative path. A static gate test will compare the two HTML bodies
  (ignoring nav/link differences) so drift is caught, not silently ignored.
- `app.js` already redirects pages with `data-requires-auth="true"` to
  `login/index.html?redirect=…` via the safe `VMRedirect` resolver (`app.js:29-42,154-161`). No new auth gate.

### 4.2 Behaviour when signed in

- `VMCalcShare.canSave()` (`calculator-runs.js:24-26`) is already true, so every Calculate persists a run
  without extra wiring. "Apply to my plan" no longer needs its login redirect branch because these
  pages are gated.
- Each tool page reads `?run=<id>` on load. To support this, add to the facade:
  - `DataProvider.getRun(id)` — decrypt-by-id in the `calculatorRuns` store.
  - `VMCalcShare.loadRun(id)` / `applyInputsToForm` hook in `calculator-runs.js`; each calculator app
    calls it once at startup if the param exists, using the same input ids it already reads/writes.
- Add pages write through existing `DataProvider.saveAccount` / `saveLoan` / `saveHolding`, then return to
  the dashboard with a hash (`#holdingsSection`, `#loansSection`) so the new row is visible. No balance
  or net-worth shortcuts: `dashboard-overview.js` already recomputes on `vm:records-changed` /
  `vm:holdings-changed` events.
- The Plan nav injection in `app.js` gains a "My tools" entry for signed-in users only; the public Tools
  label and href stay unchanged for anonymous users.

## 5. Workstream D — Saved calculator runs become actionable

**Files:** `dashboard/index.html`, `assets/js/dashboard-plan.js`, `assets/js/account-tools.js`,
`assets/css/app.css`.

1. Move `#savedRunsSection` out of the hidden `#planSummary` (`dashboard/index.html:192-198`) into a
   visible "My tools" section next to the tools hub link.
2. Friendly names: `fire-number` → "FIRE number", `sip-goal` → "SIP goal planner",
   `income-tax` → "Income tax", `home-loan` → "Home loan", etc. Show date, tool name, and headline value,
   with an explicit empty state: "Calculations you run while signed in are saved here. Open one again or
   apply it to your plan."
3. Row actions:
   - **Apply** — for the three tools supported by `VMCalcShare.applyToPlan` (`calculator-runs.js:63-179`),
     rebuild the payload from the stored run and apply after confirmation. For other tools, show
     "Open to apply" instead of a broken action.
   - **Open** — `dashboard/tools/<tool>/index.html?run=<id>` to prefill saved inputs (§4.2).
   - **Delete** — `DataProvider.deleteRun(id)` behind an in-app two-step confirm (consistent with undo
     and profile deletion; no native `confirm`).
   - Show up to 6 rows with a "View all runs" link to the hub; the hub lists all runs.
4. Keep all writes local and encrypted; no new analytics events beyond the existing consented
   `calculator_run`.

---

## 6. Testing plan (gaps this features closes)

**New/updated Playwright specs:** `tests/e2e/dashboard-layout.spec.js`, `tests/e2e/account-tools.spec.js`,
`tests/e2e/investments.spec.js`, plus targeted additions to `public-pages.spec.js`,
`accessibility.spec.js`, `auth.spec.js`, `data-integrity.spec.js`.

1. **Layout:** the first `svg`/chart in the dashboard DOM is `#overviewSpark` with an accessible name
   containing "Net worth"; "Monthly snapshots" strip sits below it; `#planSetup` is collapsed by default
   and still editable; rail order matches DOM order.
2. **Investments:** all 9 type rows render with ₹0 when empty; `+ Add PPF` deep-links to
   `dashboard/add/index.html?type=ppf`; saving a holding updates its row, the portfolio total, and net
   worth on refresh; no "illustrative" copy remains in the investments area.
3. **Auth separation:** public Tools and all six public calculators stay reachable anonymously; each
   `dashboard/tools/...` and `dashboard/add/...` page redirects to login with a safe return path when
   locked, and renders after unlock.
4. **Run lifecycle:** a signed-in calculation appears in Saved runs; Open prefills the account calculator;
   Apply updates the plan; Delete removes only that run; anonymous users create no runs.
5. **Add flows:** adding a home loan from the Loans row creates a loan record and updates the dashboard;
   adding each investment type writes the correct `type`; invalid input writes nothing.
6. **Static gate:** drift guard comparing public vs account calculator markup; all new pages pass the
   no-inline-script, relative-link, no-hardcoded-hex, Plan-nav-placement, and cache-version checks.
7. **Accessibility/responsive:** axe on every new page, focus behaviour for `+`/Apply/Delete controls,
   390px no-horizontal-overflow on dashboard hub and add page, both themes.
8. **Release:** `npm test` (static + E2E) green; bump cache/static version **v40 → v41** across all HTML,
   `sw.js` (including all precache URLs) and `scripts/check-static.js`; commit locally only — no push.

---

## 7. Risks and decisions to confirm during implementation

| Risk / choice | Recommendation |
|---|---|
| Duplicate calculator HTML in account pages can drift. | Generate once, then enforce a static drift-guard test; do not duplicate JS. |
| `applyToPlan` supports only 3 tools. | Show "Open to apply" for the other 3 rather than silently failing; extending apply mappings is a separate follow-up. |
| Prefill needs a single-run read. | Add `DataProvider.getRun(id)`; fall back to `listRuns()` filter if the facade must stay minimal. |
| Two "Net worth" labels (hero + detail card). | Hero = "Net worth"; detail card = "Net worth detail"; rail uses those exact labels. |
| Removing the illustrative ladder loses projection info. | Keep FIRE projection in the FIRE card only, explicitly labelled "Projection". |
| URL namespace. | `dashboard/tools/...` and `dashboard/add/...` keep the account area under `/dashboard/`; alternative is `/account/...` if you prefer a cleaner split. |
| Big-bang release risk. | Ship in the order A → B → C → D, each with its own tests and **one shared cache bump at the end**. |

---

## 8. Suggested execution order

1. **A** — net-worth-first layout + rail labels + tests.
2. **B** — real investments rows + add deep-links + tests.
3. **C** — signed-in tools hub/pages + add page + `getRun`/`loadRun` + tests.
4. **D** — actionable saved runs + tests.
5. Cache bump v40 → v41, full `npm test`, local commit, no push.
