# AGENTS.md — VittiMoney

## Project
Static, multi-page site on GitHub Pages. Custom domain `vittimoney.com` (see `CNAME`). No build step — pure HTML/CSS/JS.

## Stack
- Plain HTML5 + CSS3 + vanilla JS (no frameworks, no package.json)
- Fonts: **Inter** (display/body) + **JetBrains Mono** (figures/labels). Never use serif/script fonts.

## Architecture
- `assets/css/base.css` — design tokens, reset, nav, buttons, footer, and every shared UI primitive (`input`, `.form-card`, `.calc-btn`, `.outline`, `.error`, `.section-label`, `.form-fields`). Loads on every page.
- `assets/css/*.css` — one page-specific sheet per section: `home.css`, `calculator.css` (shared by all calculators), `about.css`, `tools.css`, `legal.css`, `app.css` (login + dashboard)
- `assets/js/theme.js` — light/dark toggle (loads on every page; keeps `data-theme` on `<html>`)
- Pages: `index.html`, `about/`, `tools/`, `calculators/<tool>/`, `login/`, `dashboard/`, `disclaimer.html`, `privacy.html`, `terms.html`, `404.html`
- Signed-in information architecture: four destinations — **Home · Money · Accounts · Plan** — are the dashboard screens `overview`, `money`, `records`, `planning` (`dashboard/index.html#screen=…`). Documents & backup (`#screen=vault`) and Calculators (`dashboard/planner/`) live in the profile menu; Plan also links to Calculators. `dashboard/accounts/` and `dashboard/tools/` only forward (`assets/js/page-forward.js`), keeping section hashes

### App (optional encrypted profile)
- `assets/js/store.js` — IndexedDB wrapper (`vittimoney` v1) over stores `profiles`, `accounts`, `transactions`, `loans`, `goals`, `settings`
- `assets/js/crypto.js` — `VMCrypto`: versioned PBKDF2-HMAC-SHA256 (600k for new profiles, 100k legacy) → AES-GCM 256, recovery wordlist, id/salt helpers
- `assets/js/auth.js` — profile create/unlock/lock/delete; session key in `sessionStorage` (`vm_session`), so a new tab must unlock again
- `assets/js/data-provider.js` — `DataProvider` facade + `LocalProvider`. UI code must only call `DataProvider.*`; swapping to a cloud backend is `setProvider(new CloudProvider(...))`
- `assets/js/app.js` — derives `window.VM_BASE` from its own `<script src>`, injects the nav account link, runs the auth gate, exposes `window.AppReady` (`true` | `false` redirecting | `'error'`)
- Records are stored as `{ id, profileId, iv, ct }`; **only `id` and `profileId` are queryable** — everything else must be decrypted then filtered in memory
- `assets/js/quick-parse.js` — `VMQuickParse` (pure): one typed line (`250 swiggy`, `+85000 salary`) pasted bank/card/UPI SMS, or messages from a phone SMS-backup file → transaction drafts; duplicate marking and repeat suggestions. Raw SMS text is never put in a draft
- `assets/js/tx-writer.js` — `VMTxWriter`: the one transaction write path (balance first, reversed if the record write fails); the dashboard form and Quick add both use it
- `assets/js/quick-add.js` — global Quick add dialog (nav `+`, floating `+` on phones, `n` / Ctrl-Cmd+K, `#quick-add`, `[data-quick-add]`) on signed-in pages; also receives installed-app shares (sw.js share target, one-time in-memory token) and offers Undo
- `assets/js/progress-narrative.js` — `VMProgressNarrative` (pure): the last complete month as a story (recorded flow, net-worth change between saved months, unexplained "other change", spending vs average, top categories, over-budget, one next step). Never calls the residual a return
- `assets/js/dashboard-review.js` — renders the Overview "Month in review" card; "Mark reviewed" stores only the month as an encrypted `review` snapshot
- `assets/js/dashboard-focus.js` — Dashboard progressive disclosure: closed "Planning tools" (scenario, tax, debt, allocation, household) and "More on Money" (outlook) groups; deep links open their group, "All sections" opens all, only a user's own toggle is remembered (sessionStorage)
- `sw.js` — network-first for HTML, webmanifest and unversioned CSS/JS; cache-first for versioned `?v=` CSS/JS, images and fonts; bump `CACHE_NAME` and every `?v=` together whenever those files change


## Rules
- **Links are relative, never root-absolute** (`assets/...`, not `/assets/...`) so pages work from both `file://` and the domain root. Prefer explicit `index.html` targets (e.g. `calculators/home-loan/index.html`) over bare dir paths.
- **Brand:** always "VittiMoney" (exact casing) everywhere visible. Logo = `<a class="brand"><span class="brand-mark">v</span>VittiMoney</a>`, links to `index.html`.
- **Design tokens:** use `var(--...)` from `base.css` (gold accent, dark/light themes, radii, shadows). No hardcoded hex outside token definitions. Add new palettes as tokens, not inline colors.
- **New calculator:** own folder `calculators/<name>/index.html`, load `base.css` + `calculator.css` + `../../assets/js/theme.js`, reuse `.page-head`, `.form-card` primitives, include shared nav/footer.
- **Nav consistency:** Tools → `tools/index.html` (signed-out only), About → `about/index.html`, id `#tools` anchor is homepage only. Signed-in destinations, the profile menu and the account link are injected by `app.js` — don't hardcode them. No dropdowns on destinations: a new section joins an existing screen, it does not get a nav entry. On phones (≤560px) the destinations are a bottom tab bar.
- **Currency:** INR (`₹`) default everywhere (India-first brand) — calculators still allow other currencies.
- **No external tracking/analytics.** Nothing you type leaves the browser. Local, opt-in anonymous insights in IndexedDB are allowed; they must stay device-only until a separate consented remote phase is designed.
- **Accessibility:** every page should keep Lighthouse accessibility at 100 — check contrast when adding colours, and give icon-only controls an `aria-label`.

## Deploy
`git add -A && git commit && git push`. GitHub Pages deploys `main` from repo root; `CNAME` = `vittimoney.com`. See `TODO.md` for DNS records and the remaining roadmap.