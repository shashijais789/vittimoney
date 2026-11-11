# VittiMoney — Architecture Overview

> Zero-build static site on GitHub Pages. No backend, no tracking — all calculators run in-browser.

## 0 — System Overview

![System Overview](diagrams/overview.svg)

## 1 — Deployment & Hosting

> `git add -A && git commit && git push` — Pages deploys `main` from repo root. No build step.

## 2 — Project Structure

```
vittimoney/
├─ index.html                          ← Homepage (landing)
├─ about/
│  └─ index.html                       ← About page
├─ tools/
│  └─ index.html                       ← Tools hub (all calculators)
├─ calculators/
│  ├─ index.html                       ← Redirect stub → /tools/
│  ├─ home-loan/
│  │  └─ index.html                    ← Home Loan Calculator
│  ├─ ppf/
│  │  └─ index.html                    ← PPF Calculator
│  └─ sip-goal/
│     └─ index.html                    ← SIP Goal Planner
│  └─ income-tax/
│     └─ index.html                    ← Income Tax Calculator
│  └─ other-loan/
│     └─ index.html                    ← Other Loan Calculator (any loan)
├─ assets/
│  ├─ css/
│  │  ├─ base.css                      ← Design tokens + shared primitives
│  │  ├─ home.css                      ← Homepage-specific
│  │  ├─ calculator.css                ← Shared form/schedule/chart
│  │  ├─ tools.css                     ← Hub card grid
│  │  ├─ about.css                     ← About page
│  │  └─ legal.css                     ← Legal pages
│  ├─ js/
│  │  ├─ theme.js                      ← Light/dark toggle
│  │  └─ currency.js                   ← Currency selector + VittiCurrency
│  ├─ icon.svg                         ← Favicon (SVG)
│  └─ og/
│     └─ og-image.png                  ← Open Graph image
├─ CNAME                               ← vittimoney.com
├─ TODO.md                             ← Pending items
└─ disclaimer.html, terms.html, privacy.html, 404.html
```

### Site Map (routing — relative, never root-absolute)

![Site Map](diagrams/sitemap.svg)

## 3 — Layered CSS Architecture

![Layered Frontend](diagrams/layers.svg)

### base.css (Always loaded first)
- **Design tokens** (`:root` variables): colors, radii, shadows, type scale, motion
- **Reset**: `*{margin:0;padding:0;box-sizing:border-box}`, font-smoothing, scroll-behavior
- **Shared primitives**: `.btn`, `.btn-primary`, `.btn-ghost`, `.container`, `.nav`, `.brand`, `.nav-links`, `.theme-toggle`, `.nav-currency`, `footer`
- **Page primitives**: `.page-head`, `.page-eyebrow`, `.page-sub`, `.form-card`, `.form-fields`, `.input-suffix`, `.segmented`, `.calc-btn`, `.outline`, `.danger`, `.results`, `.error`, `.note`, `.summary-new`, `.summary-box`, `.schedule-wrap`, `.schedule-header`, `.chart-box`, `.chart-svg`, `.chart-grid`, `.chart-tick`, `.chart-xlabel`, `.chart-line-corpus`, `.chart-area-corpus`, `.chart-line-invested`, `.chart-point`, `.chart-point-invested`, `.chart-hit`, `.chart-hit-circle`, `.chart-hover-line`, `.chart-tooltip`, `.formula-box`, `.f-title`, `.f-body`, `.f-result`
- **Status styles**: `.error`, `.note`, `.saved`, `.cost`
- **Responsive**: `@media (max-width:1000px)`, `@media (max-width:768px)`, `@media (max-width:560px)`
- **Print styles**: `@media print` — overrides vars to light theme, hides non-print-only elements, sets table font-size to 10px

### calculator.css (Loaded after base.css on calculator pages)
- Reuses all base.css tokens/primitives
- **Page head**: `.page-head`, `.page-eyebrow`, `.page-sub`
- **Layout**: `.app`, `.form-card`, `.schedule-section`
- **Form head/actions**: `.form-top`, `.form-top.split`, `.form-actions`, `.currency-select`, `.save-btn`, `.save-msg`
- **Form fields**: `.form-fields`, `.form-fields.cols-4`, label, `.opt-label`, `input`, `select`, `.input-suffix` (suffix positioning via `::after`)
- **Segmented toggles**: `.segmented`, `.segmented.sm`
- **Buttons**: `.outline`, `.calc-btn`, `.calc-btn.inline`, `.danger`, `#downloadPdf`
- **Results**: `.results`, `.result-row`, `.result-label`, `.result-value`, `.result-value.highlight`, `.result-value.result-date`
- **Events layout**: `.events-layout`, `.events-col`, `.calc-col`, `.section-label`, `.event-entry`
- **Summary boxes**: `.summary-new`, `.summary-box`, `.summary-box-title`, `.summary-box-title .info-icon`, `.summary-row`, `.summary-label`, `.summary-value`, `.summary-total`
- **Events summary**: `.events-summary`, `.events-summary-wrap`, `.events-summary-wrap table`, `.events-summary-wrap th`, `.events-summary-wrap td`
- **Schedule**: `.schedule-header`, `.schedule-header-actions`, `.schedule-wrap`, `.schedule-wrap table`, `.schedule-wrap th`, `.schedule-wrap td`, `.schedule-wrap tr.paid`, `.schedule-wrap tr.active`, `.schedule-wrap tr.prepay`, `.schedule-wrap tr.rate-change`
- **Formula**: `.formula-box`, `.formula-box .f-title`, `.formula-box .f-body`, `.formula-box strong`, `.formula-box .f-result`
- **Growth chart**: `.chart-box`, `.chart-svg`, `.chart-grid`, `.chart-tick`, `.chart-xlabel`, `.chart-line-corpus`, `.chart-area-corpus`, `.chart-line-invested`, `.chart-point`, `.chart-point-invested`, `.chart-hit`, `.chart-hit-circle`, `.chart-hover-line`, `.chart-tooltip`, `.chart-tooltip strong`, `.chart-tooltip .tt-invested`, `.chart-tooltip .tt-corpus`
- **Responsive**: `@media (max-width:1000px)`, `@media (max-width:768px)`, `@media (max-width:560px)`
- **Print**: `@media print` — same overrides as base.css

### home.css (Homepage only)
- Builds on base.css tokens
- Hero/header layout, KPI grid, tool grid

### tools.css (Calculators hub page only)
- Builds on base.css tokens
- Card grid `.grid` (3-column by default, responsive to 2/1/4)
- `.card`, `.card-top`, `.card-icon`, `.status-pill`, `.card h3`, `.card p`, `.card-foot`, `.card-link`
- Live/soon badge styling with blink animation

### about.css (About page only)
- Builds on base.css tokens
- `.page-head`, `.page-eyebrow`, `.page-sub`
- `.story`, `.work-list`, `.principles`, `.contact`, `.mail`

## 4 — JavaScript Architecture

### theme.js (Loads on every page)
- IIFE that watches `#btn-dark` and `#btn-light`
- `apply(theme)` sets `data-theme` on `<html>`, toggles button `.active` classes, persists to `localStorage`
- On load: reads `localStorage.getItem('vitti-theme')` or prefers-color-scheme media query
- Clicks: `#btn-dark` → `apply('dark')`, `#btn-light` → `apply('light')`

### currency.js
- Defines `window.VittiCurrency` global object
- Provides currency symbol data (₹, $, £, €, ¥, R$)
- `onChange(callback)` — registers a callback that fires on currency selection
- Callback updates `.input-suffix` data-suffix attributes via `syncCurrencySuffix()`
- Supported currencies: INR (₹), USD ($), GBP (£), EUR (€), JPY (¥), BRL (R$)

## 5 — Calculator Tool Architecture

Each calculator at `calculators/<name>/index.html` follows this pattern:

### HTML Structure
```html
<nav>                        ← Shared nav (relative links)
  <div class="container nav-inner">
    <a href="..." class="brand">VittiMoney</a>
    <div class="nav-links">...</div>
    <div class="nav-controls">
      <select class="nav-currency">...</select>
      <div class="theme-toggle">...</div>
    </div>
  </div>
</nav>

<main class="container">
  <header class="page-head">
    <p class="page-eyebrow">Calculator · <name></p>
    <h1>...</h1>
    <p class="page-sub">...</p>
  </header>

  <div class="app">
    <div class="form-card">
      <div class="form-top">...</div>
      <div class="form-fields">...</div>
      <button class="calc-btn">Calculate</button>
      <div class="error" id="error"></div>
      <div class="results" id="results">...</div>
    </div>

    <div class="schedule-section" id="scheduleSection">...</div>
  </div>

  <footer>vittimoney.com © 2026 VittiMoney</footer>
</main>

<script src="../../assets/js/theme.js"></script>
<script src="../../assets/js/currency.js"></script>
<script>calculator-specific logic</script>
```

### Shared Form Primitives (calculator.css)
- `.form-group` — label + input grouping with `margin-bottom:8px`
- `.input-suffix` — position:relative input with `::after` suffix symbol
- `.segmented` — inline-flex radio toggle group with checked state styling
- `.calc-btn` — primary wide button (green accent, white text)
- `.outline` — dashed secondary button
- `.save-btn` — save to localStorage with toast `.save-msg`
- `.danger` — close × button for events

### Calculator-Specific Logic (per tool)
- **Home Loan**: EMI calculation, amortization schedule with prepayments / monthly top-ups / rate changes, PDF download, event management
- **PPF**: Maturity value computation, annual compounding, ₹500/₹1,50,000 limits, 15-50 year tenure
- **SIP Goal**: Goal→SIP or SIP→Goal direction, inflation adjustment, growth chart (canvas-free SVG chart), year/month table view, formula display
- **Income Tax**: gross salary quick-fill (auto-derives basic 40% / HRA 20% / allowances 35% / LTA 5%, all editable), salary breakdown with auto/editable HRA exemption, Old vs New regime comparison (FY 2025-26 slabs, 87A rebate, surcharge + marginal relief, 4% cess), comparison table, bar chart with hover breakdown, PDF download, self-employed toggle
- **Other Loan**: EMI for any loan (personal/car/education/two-wheeler/gold/other presets auto-set rate + max tenure), years + months tenure, amortization schedule, summary ratio, PDF download

### Data Flow (per calculator)

![Calculator Data Flow](diagrams/dataflow.svg)

1. User fills form → clicks Calculate
2. Validation → error messages if invalid
3. `runCalculation()` — computes results, builds schedule, renders table/chart
4. `saveToStorage()` — persists form state + events to `localStorage`
5. User can modify events (prepayments/rate changes) → recalculation
6. PDF download via `window.print()` of cloned schedule section
7. All calculations run in browser — no backend, no tracking

### localStorage Keys (per calculator)
- `loanCalc` → home-loan: `{amount, rate, years, startDate, fixedEmi, events}`
- `ppfCalc` → ppf: `{freq, contribution, years, rate}`
- `sipCalc` → sip-goal: `{direction, goal, sip, corpus, years, rate, inflation, inflRate}`
- `incomeTaxCalc` → income-tax: `{employment, city, basic, hra, allow, lta, bonus, other, rent, hraExempt, d80c, nps, health, homeLoan, eduLoan, donation, savingsInt, otherDed}`
- `otherLoanCalc` → other-loan: `{type, amount, rate, years, months, startDate}`

### Navigation Links (relative, never root-absolute)
- From homepage: `tools/index.html` (Tools), `about/index.html` (About)
- From tools hub: `index.html` (Tools), `../about/index.html` (About)
- From child calculator (e.g., home-loan):
  - Up to hub: `../../tools/index.html`
  - Up to home: `../../index.html`
  - About: `../../about/index.html`

## 6 — Conventions & Rules

### Brand
- Always "VittiMoney" exact casing
- Logo: `<a class="brand"><span class="brand-mark">v</span>VittiMoney</a>` → links to `index.html`

### Links
- Relative paths only: `assets/...`, never `/assets/...`
- Prefer explicit `index.html` targets (e.g. `calculators/home-loan/index.html`) over bare dir paths

### Navigation Consistency
- Tools → `tools/index.html`
- About → `about/index.html`
- id `#tools` anchor on homepage only
- Old `calculators/index.html` keeps a redirect stub → `/tools/`

### Currency
- INR (`₹`) default everywhere
- Calculators allow other currencies (USD, GBP, EUR, JPY, BRL)
- Currency selector in nav `.nav-currency`

### OG Tags (on every page)
- `og:title`, `og:description`, `og:type`, `og:url`, `og:image`

### No External Tracking
- Nothing typed leaves the browser
- No analytics, no tracking pixels

### Responsive Breakpoints
- >1000px: grid columns adjust (5→3→2→1 on tools page)
- 768px: font-size reductions, calendar width shrink
- 560px: single column forms, calc-btn full width

### Print Styles
- `@media print` overrides :root vars to light theme
- `body > *:not(.print-only){ display:none !important; }`
- Only `.print-only` element visible
- Table font-size: 10px, backgrounds white

## 7 — Current Calculator Tools

### 1. Home Loan Calculator (`calculators/home-loan/index.html`)
- Full amortisation schedule with prepayments, rate changes
- Download PDF of month-by-month breakdown
- Fixed EMI optional (must ≥ calculated EMI)
- Events: +Add prepayment, monthly top-up (start date + optional end date) or rate change
- Summary boxes: EMIs paid, principal, interest, prepayments, remaining balance; remaining EMIs/interest left; "You saved" banner vs the original plan
- Plan comparison table + loan-facts cards (interest per ₹1, interest/day, next-EMI split, monthly outflow, +₹1,000/month what-if)
- Saved inputs/events auto-recalculate on page load; the last result is restored after a refresh
- Schedule with: paid/active/prepay/top-up/rate-change row styling

### 2. PPF Calculator (`calculators/ppf/index.html`)
- Monthly or yearly deposit frequency
- ₹500 minimum / ₹1,50,000 maximum annual deposit (Section 80C)
- Minimum 15 years, maximum 50 years tenure
- Current/past PPF interest rates as default
- Maturity value with annual compounding
- Summary: annual deposit, total invested, total interest, maturity value

### 3. SIP Goal Planner (`calculators/sip-goal/index.html`)
- Direction: Goal → SIP or SIP → Goal
- Inflation adjustment optional (compounds goal amount)
- Growth chart: SVG-based, invested vs corpus over time
- Year-wise / month-wise table view
- Formula display with FVAF calculation
- Summary: total invested, growth earned, final corpus
- PDF download of schedule

### 4. Other Loan Calculator (`calculators/other-loan/index.html`)
- Any loan — personal, car, education, two-wheeler, gold, other
- Presets auto-set typical rate + max tenure; user can edit after
- Tenure as years + months (handles sub-year loans)
- EMI, total payment, total interest, interest-to-principal ratio
- Month-wise amortization + PDF download

## 8 — Next Tools (planned)
- (open — roadmap in TODO.md)

## 9 — Deployment
```bash
git add -A
git commit -m "description"
git push
```
GitHub Pages deploys `main` from repo root; `CNAME` = `vittimoney.com`.

## 10 — TODO (from TODO.md)
- [ ] Commit and push to `origin` (shashijais789/vittimoney)
- [ ] GitHub Pages: Settings → Pages → Deploy from branch `main`, root `/`
- [ ] DNS for `vittimoney.com`: A records → 185.199.108.153 / 109 / 110 / 111 (or CNAME `www` → `shashijais789.github.io`)
- [ ] After deploy: verify `https://vittimoney.com/` serves the landing page and all pages resolve
- [ ] Verify OG previews on WhatsApp/Twitter (og:image only works once live on the domain)
- [ ] Next tools: Personal Loan EMI
- [ ] Keep nav "Tools" → `calculators/index.html` and "About" → `about/index.html` consistent on every new page
- [ ] New calculator = own folder + page CSS using the shared `base.css` tokens and `calculator.css` primitives
