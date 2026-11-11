# VittiMoney — Design Document

## Project Overview
Static, multi-page site on GitHub Pages. Custom domain `vittimoney.com`. No build step — pure HTML/CSS/JS. India-first finance tools brand.

## Architecture Layers

### 1. Entry Points
- `index.html` — Homepage (landing page with KPIs + calculator grid)
- `about/index.html` — About page (principles, work, contact)
- `tools/index.html` — Tools hub page (`calculators/index.html` redirects here)
- `calculators/<tool>/index.html` — Individual calculator pages
  - Currently: `home-loan`, `ppf`, `sip-goal`, `income-tax`, `fire-number`
- `disclaimer.html`, `terms.html`, `privacy.html`, `404.html`

### 2. Common Layout (every page)
```html
<html lang="en" data-theme="dark">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>VittiMoney — ...</title>
    <link href="assets/css/base.css">        ← LOADED FIRST
    <link href="assets/css/<page>.css">     ← page-specific
    <script src="assets/js/theme.js"></script>
  </head>
  <body>
    <nav> ← SHARED: brand + tools + about + currency + theme toggle</body>
    <main> ← page content</main>
    <footer> ← SHARED: vittimoney.com © 2026 VittiMoney</footer>
    <script src="assets/js/theme.js"></script>
    <script src="assets/js/currency.js"></script>
  </body>
</html>
```

### 3. Shared Navigation (base.css)
- `.brand` — `<a class="brand"><span class="brand-mark">v</span>VittiMoney</a>` → `index.html`
- `.nav-links` — Tools → `tools/index.html`, About → `about/index.html`
- `.nav-currency` — select with INR/USD/GBP/EUR/BRL options
- `.theme-toggle` — dark/light buttons with `data-theme` on `<html>`

### 4. Design Tokens (base.css :root)
| Token | Dark | Light |
|-------|------|-------|
| `--bg` | `#0A0B0D` | `#F6F6F4` |
| `--panel` | `#131519` | `#FFFFFF` |
| `--accent` | `#C9A15A` | `#9C7A3C` |
| `--radius` | `14px` | `14px` |
| `--shadow` | `0 1px 2px... + 0 12px 32px` | `0 1px 2px... + 0 12px 28px` |
| `--text` | `#EDEDEF` | `#14161A` |

### 5. Page-Specific Stylesheets
- `home.css` — homepage hero, KPIs, tool grid
- `calculator.css` — shared form/schedule/chart primitives used by ALL calculators
- `about.css` — about page layout
- `tools.css` — tools hub card grid
- `legal.css` — disclaimer/terms/privacy pages

### 6. Calculator Structure (each tool)
```
calculators/<name>/index.html
├─ <nav> (same pattern, relative links: ../index.html, ../../index.html)
├─ <header class="page-head"> (eyebrow + h1 + sub)
├─ <div class="app">
│  ├─ <div class="form-card">
│  │   ├─ form fields (.form-group, .input-suffix, .segmented)
│  │   ├─ .form-actions (save btn + calc btn)
│  │   └─ results area (.results, .result-row)
│  ├─ <div class="schedule-section"> (amortization table, PDF download)
│  └─ <footer> (vittimoney.com © 2026)
├─ <script src="../../assets/js/theme.js"></script>
├─ <script src="../../assets/js/currency.js"></script>
└─ <script> calculator-specific logic </script>
```

### 7. Shared Form Primitives (calculator.css)
- `.form-group` + `.input-suffix` — input with suffix symbol (₹/$/etc)
- `.segmented` — radio button toggle group (frequency, direction, inflation)
- `.calc-btn` — primary green button, `.outline` — dashed secondary
- `.save-btn` — save to localStorage, `.save-msg` — toast
- `.schedule-wrap` — max-height scrollable table
- `.chart-box` — growth chart with tooltip

### 8. Calculator Tools (current)

**Home Loan Calculator** (`calculators/home-loan/index.html`)
- Full amortisation schedule with prepayments, monthly top-ups and rate changes
- Monthly top-up: an extra amount paid every EMI from a chosen start date (optional end date; blank = till the loan ends), straight to principal
- Download PDF of schedule
- Fixed EMI optional, events (+/rate change/prepayment/top-up)
- Summary boxes: EMIs paid, principal, interest, prepayments, top-ups; remaining EMIs (with years/months), principal left, interest left
- "You saved" banner (green): EMIs saved, total amount saved, time saved vs the original schedule
- Repayment progress bar in the Till Date box (total principal repaid incl. top-ups)
- "Original plan vs your plan" comparison table (EMIs, final EMI date, interest, total payment, interest per ₹1) shown whenever events exist
- Loan facts cards: interest per ₹1 borrowed, next EMI principal/interest split, current monthly outflow, average interest per day
- "What if" banner: extra ₹1,000/month from the next EMI, with interest saved and EMIs cut
- Saved inputs and events are recalculated automatically on page load, so the last result reappears after a refresh (no need to press Calculate again)

**PPF Calculator** (`calculators/ppf/index.html`)
- Monthly or yearly deposit frequency
- ₹500 min / ₹1,50,000 max annual deposit (Section 80C)
- Minimum 15 years, max 50 years tenure
- Maturity value with annual compounding

**SIP Goal Planner** (`calculators/sip-goal/index.html`)
- Goal → SIP or SIP → Goal direction
- Inflation adjustment optional
- Growth chart (invested vs corpus)
- Year-wise / month-wise table view
- Formula display

**Income Tax Calculator** (`calculators/income-tax/index.html`)
- Gross Salary quick-fill at the top: auto-derives basic (40%), HRA (20%), allowances (35%) and LTA (5%), all editable after
- Salary breakdown (basic, HRA, allowances, LTA, bonus, other income)
- HRA exemption auto-calculated from rent + city type, editable by user
- Old vs New regime comparison (FY 2025-26 slabs + 87A rebate + surcharge with marginal relief + 4% cess)
- Comparison table, bar chart with hover breakdown, PDF download
- Self-employed toggle (no standard deduction, deductions excluded)

**Other Loan Calculator** (`calculators/other-loan/index.html`)
- Any loan — personal, car, education, two-wheeler, gold, other
- Loan type presets auto-set typical rate + max tenure, editable after
- Tenure as years + months (handles sub-year loans)
- EMI, total payment, total interest, interest-to-principal ratio
- Month-wise amortization + PDF download

### 9. Currency Handling
- Default INR (₹) everywhere
- Currency selector in nav `.nav-currency`
- `currency.js` — `window.VittiCurrency` global with `onChange` callback
- `syncCurrencySuffix()` updates `.input-suffix` data-suffix attributes
- Supported: ₹, $, £, €, ¥, R$

### 10. Data & Storage
- **localStorage per calculator** (no backend):
  - `loanCalc` → amount, rate, years, startDate, fixedEmi, events
  - `ppfCalc` → freq, contribution, years, rate
  - `sipCalc` → direction, goal, sip, corpus, years, rate, inflation
  - `incomeTaxCalc` → employment, city, salary breakdown, HRA exemption, deductions
  - `otherLoanCalc` → type, amount, rate, years, months, startDate
- **Calculations entirely in browser** — no data sent anywhere
- **PDF download** via `window.print()` of cloned schedule section
- **No tracking/analytics** — nothing leaves the browser

### 11. Responsive Breakpoints
| Width | Changes |
|-------|---------|
| >1000px | 5-column grid → 3-column → 2-column → 1-column |
| >1600px | 4-column grid on tools page |
| 768px | font-size reductions, calendar width shrink |
| 560px | single column forms, calc-btn full width |

### 12. Print Styles (calculator.css @media print)
- `:root` vars switched to light theme colors
- `body > *:not(.print-only){ display:none }`
- Only `.print-only` element visible
- Table font-size: 10px, backgrounds white

### 13. Conventions & Rules
- **Brand**: always "VittiMoney" exact casing
- **Logo**: `<a class="brand"><span class="brand-mark">v</span>VittiMoney</a>` → `index.html`
- **Links**: relative paths (`assets/...`, never `/assets/...`)
- **Nav consistency**: Tools → `tools/index.html`, About → `about/index.html`
- **Currency**: INR default, calculators allow others
- **No external tracking/analytics**
- **OG tags** on every page: og:title, og:description, og:type, og:url, og:image

### 14. TODO / Next Steps (from TODO.md)
- [ ] Commit and push to `origin` (shashijais789/vittimoney)
- [ ] GitHub Pages: Settings → Pages → Deploy from branch `main`, root `/`
- [ ] DNS for `vittimoney.com`: A records or CNAME
- [ ] After deploy: verify all pages resolve
- [ ] Verify OG previews on WhatsApp/Twitter
- [ ] Next tools: (roadmap open)
- [ ] Keep nav consistent on every new page
- [ ] New calculator = own folder + page CSS using `base.css` tokens + `calculator.css` primitives

### 15. File Structure Summary
```
vittimoney/
├─ index.html                          ← homepage
├─ about/
│  └─ index.html                       ← about page
├─ tools/
│  └─ index.html                       ← hub page (grouped: Calculators + Planner)
├─ calculators/
│  ├─ index.html                       ← redirect stub → /tools/
│  ├─ home-loan/
│  │  └─ index.html                    ← home loan calculator
│  ├─ ppf/
│  │  └─ index.html                    ← PPF calculator
│  └─ sip-goal/
│     └─ index.html                    ← SIP goal planner
├─ assets/
│  ├─ css/
│  │  ├─ base.css                      ← tokens + shared primitives
│  │  ├─ home.css                      ← homepage
│  │  ├─ calculator.css                ← shared form/schedule/chart
│  │  ├─ tools.css                     ← hub card grid
│  │  ├─ about.css                     ← about page
│  │  └─ legal.css                     ← disclaimer/terms/privacy
│  ├─ js/
│  │  ├─ theme.js                      ← light/dark toggle
│  │  └─ currency.js                   ← currency selector + VittiCurrency
│  ├─ icon.svg                         ← favicon (SVG)
│  └─ og/
│     └─ og-image.png                  ← Open Graph image
├─ CNAME                               ← vittimoney.com
├─ TODO.md                             ← pending items
├─ disclaimer.html, terms.html, privacy.html, 404.html
└─ sitemap.xml
```

## Implementation Notes for New Calculators

1. **Create folder**: `calculators/<name>/index.html`
2. **Load these 3 stylesheets**: `base.css`, `calculator.css`, plus one page-specific if needed
3. **Load these 2 scripts**: `../../assets/js/theme.js`, `../../assets/js/currency.js`
4. **Reuse these primitives**: `.page-head`, `.form-card`, `.form-group`, `.input-suffix`, `.segmented`, `.calc-btn`, `.save-btn`, `.schedule-section`, `.chart-box`
5. **Navigation links** from child calculator:
   - Up: `../../index.html` (home) or `../../tools/index.html` (hub)
   - Tools hub: `../../tools/index.html`
   - About: `../../about/index.html`
6. **Currency**: use `.nav-currency` from shared nav, or inline `.form-group input-suffix`
7. **localStorage key**: `<tool>Calc` (e.g., `taxRegimeCalc`, `personalLoanCalc`)

---

Design document saved to `design/design-document.md`.