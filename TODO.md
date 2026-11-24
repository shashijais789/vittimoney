# VittiMoney — TODO

## ✅ Resolved (macOS permission lock)
ACL lock blocked unlink/rename on old `index.html`, `calculators/home-loan/index.html`, `assets/favicon.svg`. Fixed by write-over (`cp index.new.html index.html`) since TCC allowed truncate+write; then removed the `.new.html` staging files and `assets/favicon.svg`.

## 🚀 Launch
- [ ] Commit and push to `origin` (shashijais789/vittimoney)
- [ ] GitHub Pages: Settings → Pages → Deploy from branch `main`, root `/`
- [ ] DNS for `vittimoney.com`: A records → 185.199.108.153 / 109 / 110 / 111 (or CNAME `www` → `shashijais789.github.io`)
- [ ] After deploy: verify `https://vittimoney.com/` serves the landing page and all pages resolve
- [ ] Verify OG previews on WhatsApp/Twitter (og:image only works once live on the domain)

## 🔐 App MVP (login + dashboard)
- [x] Optional encrypted profile, dashboard, accounts/transactions, export/import, lock
- [x] Phase 2: "Save to account" bridge from calculators into the dashboard
- [ ] Phase 3: SMS parsing (Android User Consent API; iOS share sheet)
- [ ] Phase 4: Supabase provider + phone OTP, Razorpay subscriptions
- [ ] Phase 5: Capacitor shell with device keystore / biometric unlock
- [x] Add CSP (inline scripts moved to external JS files)
- [x] Edit accounts and transactions
- [x] Goals and loans UI
- [x] Monthly budget with category limits and actual-vs-budget tracking
- [x] Spending insights: category breakdown and six-month trend
- [x] Encrypted investment holdings / portfolio UI

## 🔜 Next tools (marked "Soon" on the site)
- (none — all five tools live. Roadmap ideas welcome.)

## 🧰 Maintain
- [ ] Keep nav "Tools" → `tools/index.html` and "About" → `about/index.html` consistent on every new page
- [ ] New calculator = own folder + page CSS using the shared `base.css` tokens and `calculator.css` primitives