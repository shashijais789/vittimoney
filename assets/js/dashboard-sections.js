// dashboard-sections.js — the authored dashboard sections, injected at page load.
// Kept in one place so the Dashboard, Accounts and Planner pages share identical markup.
window.DASHBOARD_SECTION_HTML = `
  <header class="page-head">
    <h1 id="welcomeTitle">Your finances</h1>
    <p class="page-sub" id="welcomeSub">Loading…</p>
    <p class="page-head-actions" id="screenActions" hidden><a class="outline" id="screenActionCalculators" href="planner/index.html">Calculators</a></p>
  </header>

  <!-- Net worth overall is the topmost chart; monthly snapshots follow -->
  <section id="overviewSection" aria-label="Net worth and monthly snapshots" style="margin-top:4px">
    <div class="dash" id="overviewHero">
      <div class="dash-head">
        <div>
          <p class="dash-label">Net worth</p>
          <p class="dash-sub">Accounts and investments minus loans and card dues, from what you’ve recorded.</p>
        </div>
        <span class="delta" id="overviewDelta" title="Change from the previous recorded month">—</span>
      </div>
      <div class="dash-value" id="overviewNetWorth">₹0.00</div>
      <p class="dash-card-sub" id="overviewNetWorthBreakdown" hidden></p>
      <p class="dash-card-sub" id="overviewHistoryStart" hidden>History starts this month. Net worth is saved once a month on this device; the chart appears once there are two months to compare.</p>
      <svg class="spark" id="overviewSpark" viewBox="0 0 320 96" preserveAspectRatio="none" role="img" aria-label="Net worth over the last six months">
        <defs>
          <linearGradient id="overviewFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <path class="spark-area" id="overviewSparkArea" d=""></path>
        <path class="spark-line" id="overviewSparkLine" d=""></path>
      </svg>
      <div id="overviewTrajectoryRange" role="group" aria-label="Net worth chart period">
        <button id="overviewRange6M" type="button" data-months="6" aria-pressed="true" disabled>6M</button>
        <button id="overviewRange24M" type="button" data-months="24" aria-pressed="false" disabled>24M</button>
      </div>
      <p id="overviewTrajectoryNote" class="dash-card-sub" aria-live="polite"></p>
      <dl id="overviewChange" class="overview-change">
        <div>
          <dt>Net worth change</dt>
          <dd id="overviewChangeNetWorth">—</dd>
        </div>
        <div>
          <dt>Recorded cash flow</dt>
          <dd id="overviewChangeCashFlow">—</dd>
        </div>
        <div>
          <dt>Other (valuation, transfers, unrecorded flow)</dt>
          <dd id="overviewChangeOther">—</dd>
        </div>
      </dl>
    </div>

    <div class="monthly-snapshots" id="monthlySnapshots">
      <p class="section-label">Monthly snapshots</p>
      <div class="dash-card" style="margin-top:12px">
        <div class="dash-stats monthly-snapshot-stats">
          <div class="ds"><span class="ds-label" id="overviewSavedLabel">Saved this month</span><strong id="overviewSaved">₹0.00</strong></div>
          <div class="ds"><span class="ds-label">Invested · Recorded</span><strong id="overviewInvested">₹0.00</strong></div>
          <div class="ds"><span class="ds-label">EMIs / month · Recorded</span><strong id="overviewEmi">₹0.00</strong></div>
        </div>
        <p class="dash-card-sub" id="overviewSavedNote" hidden style="margin-top:8px">From your saved money snapshot until you add recorded transactions (on this device).</p>
      </div>
      <p class="dash-card-sub" id="overviewNarrative" style="margin-top:14px" aria-live="polite"></p>
      <div class="kpis" id="overviewKpis" style="margin-top:10px">
      <div class="kpi">
        <span class="kpi-label">Savings rate</span>
        <span class="kpi-value" id="kpiSavingsRate">—</span>
        <span class="kpi-delta" id="kpiSavingsRateDelta">From recorded cash flow</span>
      </div>
      <div class="kpi">
        <span class="kpi-label">Active EMIs</span>
        <span class="kpi-value" id="kpiEmiCount">0</span>
        <span class="kpi-delta" id="kpiEmiDelta">No active loans</span>
      </div>
      <div class="kpi">
        <span class="kpi-label">Portfolio return</span>
        <span class="kpi-value" id="kpiReturn">0%</span>
        <span class="kpi-delta" id="kpiReturnDelta">No holdings yet</span>
      </div>
      <div class="kpi">
        <span class="kpi-label">FIRE progress</span>
        <span class="kpi-value" id="kpiFireProgress">—</span>
        <span class="kpi-delta" id="kpiFireDelta">Add a money snapshot</span>
      </div>
      </div>
    </div>

    <div class="month-review" id="monthReview" aria-labelledby="monthReviewTitle" hidden>
      <div class="section-label-row">
        <h2 class="section-label" id="monthReviewTitle">Month in review</h2>
        <span class="dash-card-sub" id="monthReviewMonth"></span>
      </div>
      <div class="dash-card month-review-card">
        <p class="month-review-headline" id="monthReviewHeadline"></p>
        <div id="monthReviewBody">
          <ul class="month-review-lines" id="monthReviewLines"></ul>
          <div class="month-review-actions">
            <a class="calc-btn inline" id="monthReviewNext" href="#paceSection">Check your goal pace</a>
            <button class="outline" id="monthReviewDone" type="button">Mark reviewed</button>
          </div>
        </div>
        <p class="dash-card-sub month-review-done" id="monthReviewDoneNote" hidden>Reviewed. The next story appears when this month ends. <button type="button" class="empty-state-action" id="monthReviewShow">Show again</button></p>
        <details class="month-review-why">
          <summary>Why am I seeing this?</summary>
          <p class="dash-card-sub">Built on this device from your own records for the last complete month: recorded income and spending, and the net worth saved for that month and the month before. “Other change” is whatever recorded cash flow does not explain — investment values, loan balances and balance edits. It is not a return figure, a benchmark or advice. Marking a month reviewed saves only the month, encrypted.</p>
        </details>
      </div>
    </div>

    <div class="overview-setup" id="overviewSetup" aria-labelledby="overviewSetupTitle" hidden>
      <div class="section-label-row">
        <h2 class="section-label" id="overviewSetupTitle">Get set up</h2>
        <span class="dash-card-sub">On this device</span>
      </div>
      <p class="dash-card-sub" id="overviewSetupSummary" style="margin:4px 0 10px">Complete these steps to unlock your full dashboard.</p>
      <ol class="setup-checklist" id="overviewSetupList">
        <li class="setup-step" data-step="account"><span class="setup-step-check" aria-hidden="true"></span><span class="setup-step-text">Add an account</span><a class="setup-step-action" href="#accountsSection" data-setup-action="account">Add</a></li>
        <li class="setup-step" data-step="transaction"><span class="setup-step-check" aria-hidden="true"></span><span class="setup-step-text">Record a transaction</span><a class="setup-step-action" href="#transactionsSection" data-setup-action="transaction">Add</a></li>
        <li class="setup-step" data-step="snapshot"><span class="setup-step-check" aria-hidden="true"></span><span class="setup-step-text">Complete the money snapshot</span><a class="setup-step-action" href="#planSetup" data-setup-action="snapshot">Set up</a></li>
        <li class="setup-step" data-step="goal"><span class="setup-step-check" aria-hidden="true"></span><span class="setup-step-text">Set a goal</span><a class="setup-step-action" href="#goalsSection" data-setup-action="goal">Add</a></li>
      </ol>
    </div>

    <div class="overview-next" id="overviewNext" aria-labelledby="overviewNextTitle">
      <div class="section-label-row">
        <h2 class="section-label" id="overviewNextTitle">Next on your dashboard</h2>
        <button class="overview-next-dismiss" id="overviewNextDismiss" type="button" aria-label="Dismiss next actions">Dismiss</button>
      </div>
      <div class="overview-next-grid" id="overviewNextCards"></div>
    </div>

  </section>

  <!-- Income / FIRE / allocation summary -->
  <section class="dash-grid" id="planSummary" style="display:none;margin-top:16px" aria-label="Financial plan summary">
    <div class="dash-card dash-card-wide">
      <div class="dash-card-head">
        <span class="dash-card-title">Income &amp; tax</span>
        <span class="dash-card-sub" id="planRuleset">Estimated</span>
      </div>
      <div class="dash-row">
        <div class="dash-mini"><span class="dash-mini-label">Net monthly</span><span class="dash-mini-val positive" id="planNetMonthly">₹0</span></div>
        <div class="dash-mini"><span class="dash-mini-label">Est. annual tax</span><span class="dash-mini-val" id="planTax">₹0</span></div>
        <div class="dash-mini"><span class="dash-mini-label">Savings capacity</span><span class="dash-mini-val" id="planSavings">₹0</span></div>
      </div>
      <p class="dash-card-sub" id="planSavingsRate" style="margin-top:10px"></p>
    </div>

    <div class="dash-card">
      <div class="dash-card-head">
        <span class="dash-card-title">FIRE plan</span>
        <span class="dash-card-sub" id="planFireAge">Age 50</span>
      </div>
      <div class="dash-big" id="planFireTarget">₹0</div>
      <div class="dash-row" style="margin-top:10px">
        <div class="dash-mini"><span class="dash-mini-label">Gap</span><span class="dash-mini-val" id="planFireGap">₹0</span></div>
        <div class="dash-mini"><span class="dash-mini-label">SIP needed</span><span class="dash-mini-val" id="planFireSip">₹0</span></div>
      </div>
      <button class="pencil-btn" id="editFireBtn" style="margin-top:12px" aria-label="Edit money snapshot" title="Edit money snapshot"><span class="pencil-glyph" aria-hidden="true">&#9998;</span> <span class="pencil-label">Edit</span></button>
    </div>

  </section>

  <!-- Money snapshot: rarely changed assumptions, collapsed to a compact card -->
  <section class="form-card snapshot-card" id="planSetup" style="margin-top:16px" aria-labelledby="planSetupTitle">
    <div class="plan-setup-head">
      <div>
        <h2 id="planSetupTitle" style="margin:0 0 6px">Money snapshot</h2>
        <p class="dash-card-sub" id="planSetupHint" style="margin:0">Your income, expenses and date of birth. Rarely needs changing.</p>
        <dl class="dash-row snapshot-table" id="planSetupSummary" hidden></dl>
      </div>
      <button class="pencil-btn" id="editSnapshotBtn" type="button" aria-label="Edit money snapshot" title="Edit money snapshot" aria-controls="planSetupBody" aria-expanded="false"><span class="pencil-glyph" aria-hidden="true">&#9998;</span> <span class="pencil-label">Edit</span></button>
    </div>
    <div id="planSetupBody" style="margin-top:18px" hidden>
      <form id="planSetupForm">
        <div class="form-fields cols-2">
          <div class="form-group">
            <label for="setupIncomePeriod">Income period</label>
            <select id="setupIncomePeriod">
              <option value="monthly" selected>Gross monthly income</option>
              <option value="annual">Gross annual income</option>
            </select>
          </div>
          <div class="form-group input-suffix" data-suffix="&#8377;">
            <label for="setupIncome">Gross income <span aria-hidden="true">*</span></label>
            <input type="number" id="setupIncome" min="1" step="any" required placeholder="100000">
          </div>
          <div class="form-group">
            <label for="setupDob">Date of birth <span aria-hidden="true">*</span></label>
            <input type="date" id="setupDob" min="1926-01-01" required aria-describedby="setupDobHint">
            <span class="opt-label" id="setupDobHint">Age 18–100</span>
          </div>
          <div class="form-group input-suffix" data-suffix="&#8377;">
            <label for="setupExpenses">Monthly expenses <span aria-hidden="true">*</span></label>
            <input type="number" id="setupExpenses" min="0" step="any" required placeholder="50000">
          </div>
        </div>
        <div class="error" id="planSetupError" role="alert" aria-live="polite"></div>
        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <button type="submit" class="calc-btn" style="margin-top:12px">Save snapshot</button>
          <button type="button" class="outline" id="cancelSnapshotBtn" style="margin-top:12px" hidden>Cancel</button>
        </div>
      </form>
    </div>
  </section>

  <!-- Desired vs actual moved from Overview: planning detail lives on Planning -->
  <div class="dash-card" id="planGapCard" style="margin-top:16px">
    <div class="dash-card-head">
      <span class="dash-card-title">Desired vs actual</span>
      <span class="dash-card-sub">Where you stand today</span>
    </div>
    <div id="planGap" class="runs-list"><p class="empty-state">No plan yet.</p></div>
  </div>

  <!-- Planning dependency: the tools below all read the same snapshot -->
  <div class="dash-card" id="planDependency" hidden style="margin-top:16px;display:none" aria-labelledby="planDependencyTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="planDependencyTitle">Start with your money snapshot</span>
      <span class="dash-card-sub">Unlocks the tools below</span>
    </div>
    <p class="dash-card-sub" id="planDependencyNote">Scenario, tax, goal pace and allocation read the same snapshot. Add income, date of birth and expenses once, then come back here.</p>
    <button class="outline" type="button" data-open-plan-setup style="margin-top:12px">Set up money snapshot</button>
  </div>

  <!-- Local what-if projections from the encrypted snapshot on this device -->
  <div class="section-label-row" id="scenarioSection" style="margin-top:24px">
    <h2 class="section-label">Scenario simulator</h2>
    <span class="dash-card-sub">Local what-if projections</span>
  </div>
  <div class="dash-card" aria-labelledby="scenarioTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="scenarioTitle">What if …?</span>
      <span class="dash-card-sub">On this device</span>
    </div>
    <div class="sim-controls">
      <div class="sim-field">
        <label for="simExtraSip">Extra monthly investment</label>
        <input type="number" id="simExtraSip" min="0" step="any" value="5000" inputmode="decimal" aria-describedby="simHint">
      </div>
      <div class="sim-field">
        <label for="simRetireAge">Retirement age</label>
        <input type="number" id="simRetireAge" min="18" max="100" step="1" value="55" inputmode="numeric" aria-describedby="simHint">
      </div>
      <div class="sim-field">
        <label for="simRaise">Raise percent</label>
        <input type="number" id="simRaise" min="0" max="100" step="any" value="10" inputmode="decimal" aria-describedby="simHint">
      </div>
      <button type="button" class="calc-btn" id="simRunBtn">Run scenarios</button>
    </div>
    <p class="dash-card-sub" id="simHint">Extra investment is added to your current assumed SIP. A raise assumes the full extra net income is invested. The shaded band varies returns by ±2 percentage points; it is not a probability forecast.</p>
    <div class="error" id="simError" role="alert"></div>
    <p class="dash-card-sub" id="simSummary" role="status" aria-live="polite"></p>
    <div id="simResults"><p class="empty-state">Set up your money snapshot to run what-if scenarios. <button type="button" class="empty-state-action" data-open-plan-setup>Set up now</button></p></div>
    <details class="sim-disclosure">
      <summary>How are these projections calculated?</summary>
      <p class="dash-card-sub">Projections use the encrypted money snapshot saved on this device. Nothing is uploaded. Only the named what-if changes: investing more or getting a raise changes the assumed monthly SIP (a raise also recalculates tax), and retiring sooner uses the earlier age and its lower target at that age. The shaded band varies returns by ±2 percentage points.</p>
    </details>
  </div>

  <!-- On-device old vs new regime comparison from the encrypted snapshot -->
  <div class="section-label-row" id="taxPlannerSection" style="margin-top:24px">
    <h2 class="section-label">Tax planner</h2>
    <span class="dash-card-sub">Local old vs new regime comparison</span>
  </div>
  <div class="dash-card" aria-labelledby="taxPlannerTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="taxPlannerTitle">Regime comparison</span>
      <span class="dash-card-sub" id="taxPlanRuleset">Estimated</span>
    </div>
    <div class="tax-controls">
      <div class="tax-field">
        <label for="taxExtra80c">Extra annual 80C investment</label>
        <input type="number" id="taxExtra80c" min="0" step="any" value="0" inputmode="decimal" aria-describedby="taxPlanHint">
      </div>
      <button type="button" class="calc-btn" id="taxRunBtn">Compare regimes</button>
    </div>
    <p class="dash-card-sub" id="taxPlanHint">Uses the encrypted money snapshot saved on this device. Extra 80C is a what-if only: it is not saved and applies to the old regime only.</p>
    <div class="error" id="taxPlanError" role="alert"></div>
    <p class="dash-card-sub" id="taxPlanSummary" role="status" aria-live="polite"></p>
    <div id="taxPlanResults"><p class="empty-state">Set up your money snapshot to see your tax planner. <button type="button" class="empty-state-action" data-open-plan-setup>Set up now</button></p></div>
    <details>
      <summary>How are these estimates calculated?</summary>
      <p class="dash-card-sub">These estimates are calculated on this device from your encrypted snapshot. Nothing is uploaded. Capital gains and business income are not modelled. The ruleset is shown above; verify the numbers before filing.</p>
    </details>
  </div>

  <!-- On-device goal pacing and emergency-fund runway from encrypted records -->
  <div class="section-label-row" id="paceSection" style="margin-top:24px">
    <h2 class="section-label">Goal pace &amp; runway</h2>
    <span class="dash-card-sub">Local targets and cash cover</span>
  </div>
  <div class="dash-card" aria-labelledby="paceTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="paceTitle">Pace and resilience</span>
      <span class="dash-card-sub" id="paceRuleset">Local only · no writes</span>
    </div>
    <div class="pace-controls">
      <div class="pace-field">
        <label for="paceOutflow">Monthly essentials</label>
        <input type="number" id="paceOutflow" min="0" step="any" inputmode="decimal" aria-describedby="paceHint">
      </div>
      <div class="pace-field">
        <label for="paceTargetMonths">Target months of cover</label>
        <input type="number" id="paceTargetMonths" min="1" max="60" step="1" value="6" inputmode="numeric" aria-describedby="paceHint">
      </div>
      <div class="pace-field">
        <label for="paceAnnualRate">Assumed annual return (%)</label>
        <input type="number" id="paceAnnualRate" min="0" max="30" step="0.5" value="8" inputmode="decimal" aria-describedby="paceHint">
      </div>
      <button type="button" class="calc-btn" id="paceRunBtn">Refresh estimates</button>
    </div>
    <p class="dash-card-sub" id="paceHint">Uses the encrypted goals and accounts saved on this device. Control edits are unsaved local what-ifs. Only bank and cash balances count toward the runway.</p>
    <div class="error" id="paceError" role="alert"></div>
    <p class="dash-card-sub" id="paceSummary" role="status" aria-live="polite"></p>
    <div id="paceResults"><p class="empty-state">Set up your money snapshot to see goal pace. <button type="button" class="empty-state-action" data-open-plan-setup>Set up now</button></p></div>
    <details class="pace-disclosure">
      <summary>How are these estimates calculated?</summary>
      <p class="dash-card-sub">These estimates are computed on this device from your encrypted records. Nothing is uploaded. SIP projections use the shown annual return and are not guarantees. The runway counts only bank and cash balances, not investments. Your saved expenses plus saved loan EMIs seed the monthly outflow, but control edits are not saved.</p>
    </details>
  </div>

  <!-- Money opens with the most actionable number, then budget vs actual, review and attention -->
  <div class="section-label-row" id="thisWeekSection" style="margin-top:24px">
    <h2 class="section-label">This week</h2>
    <span class="dash-card-sub" id="thisWeekUpdated">Local only</span>
  </div>
  <div class="dash-card" aria-labelledby="thisWeekTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="thisWeekTitle">Safe to spend</span>
      <span class="dash-card-sub">Reused from your 90-day outlook</span>
    </div>
    <div class="this-week-grid">
      <div class="this-week-figure">
        <span class="this-week-label">Safe to spend this week</span>
        <strong class="this-week-value" id="thisWeekSafe">—</strong>
      </div>
      <div class="this-week-figure">
        <span class="this-week-label">Recurring commitments</span>
        <strong class="this-week-value" id="thisWeekRecurring">—</strong>
      </div>
    </div>
    <p class="dash-card-sub" id="thisWeekNote" style="margin-top:10px">Add income and expense records to see this week. The 90-day detail stays below.</p>
  </div>

  <!-- Monthly budget: budget vs actual, with over-budget categories echoed in the review -->
  <div class="section-label-row" id="budgetSection" style="margin-top:24px">
    <h2 class="section-label">Budget vs actual</h2>
    <button class="pencil-btn" id="editBudgetPencil" type="button" aria-label="Edit monthly budget" title="Edit monthly budget"><span class="pencil-glyph" aria-hidden="true">&#9998;</span> <span class="pencil-label">Edit</span></button>
  </div>
  <div class="dash-card">
    <div class="dash-card-head">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button class="budget-nav" id="budgetPrev" type="button" aria-label="Previous month">&#8249;</button>
        <span class="budget-month" id="budgetMonthLabel"></span>
        <button class="budget-nav" id="budgetNext" type="button" aria-label="Next month">&#8250;</button>
        <button class="budget-today" id="budgetToday" type="button">This month</button>
      </div>
    </div>
    <div class="dash-row" style="margin-bottom:16px">
      <div class="dash-mini">
        <span class="dash-mini-label">Budgeted</span>
        <span class="dash-mini-val" id="budgetTotalLimit">₹0.00</span>
      </div>
      <div class="dash-mini">
        <span class="dash-mini-label">Spent</span>
        <span class="dash-mini-val" id="budgetTotalActual">₹0.00</span>
      </div>
      <div class="dash-mini">
        <span class="dash-mini-label">Remaining</span>
        <span class="dash-mini-val" id="budgetTotalRemaining">₹0.00</span>
      </div>
      <div class="dash-mini">
        <span class="dash-mini-label">Status</span>
        <span class="dash-mini-val" id="budgetStatus">No budget set</span>
      </div>
    </div>
    <div id="budgetList" class="budget-list">
      <p class="empty-state">No spending or limits yet for this month. Set a budget to get started.</p>
    </div>
    <div id="budgetBaseline" class="budget-baseline" hidden>
      <p id="budgetBaselineMessage" class="dash-card-sub"></p>
      <div id="budgetBaselineList" role="list"></div>
      <button type="button" id="budgetBaselineApply" class="outline" hidden>Use these amounts</button>
    </div>
    <div class="dash-actions">
      <button class="outline" id="editBudgetBtn" style="margin-top:12px" aria-controls="budgetForm" aria-expanded="false">+ Set budget</button>
    </div>
  </div>

  <!-- Add / edit budget form (hidden) -->
  <form class="form-card" id="budgetForm" style="display:none;margin-top:12px">
    <h3 id="budgetFormTitle" style="margin:0 0 12px">Set monthly budget</h3>
    <p class="dash-card-sub" style="margin-bottom:16px">Leave a category blank for no limit. Amounts reset each month.</p>
    <div class="form-fields cols-3">
      <div class="form-group input-suffix" data-suffix="&#8377;"><label for="budget_food">Food &amp; dining</label><input type="number" id="budget_food" step="0.01" min="0" placeholder="0"></div>
      <div class="form-group input-suffix" data-suffix="&#8377;"><label for="budget_transport">Transport</label><input type="number" id="budget_transport" step="0.01" min="0" placeholder="0"></div>
      <div class="form-group input-suffix" data-suffix="&#8377;"><label for="budget_shopping">Shopping</label><input type="number" id="budget_shopping" step="0.01" min="0" placeholder="0"></div>
      <div class="form-group input-suffix" data-suffix="&#8377;"><label for="budget_bills">Bills &amp; utilities</label><input type="number" id="budget_bills" step="0.01" min="0" placeholder="0"></div>
      <div class="form-group input-suffix" data-suffix="&#8377;"><label for="budget_health">Health</label><input type="number" id="budget_health" step="0.01" min="0" placeholder="0"></div>
      <div class="form-group input-suffix" data-suffix="&#8377;"><label for="budget_entertainment">Entertainment</label><input type="number" id="budget_entertainment" step="0.01" min="0" placeholder="0"></div>
      <div class="form-group input-suffix" data-suffix="&#8377;"><label for="budget_other">Other</label><input type="number" id="budget_other" step="0.01" min="0" placeholder="0"></div>
    </div>
    <div class="error" id="budgetError" role="alert" aria-live="polite"></div>
    <div style="display:flex;gap:12px">
      <button class="calc-btn" id="saveBudgetBtn" type="submit">Save</button>
      <button class="outline" id="cancelBudgetBtn" type="button">Cancel</button>
      <button class="outline" id="deleteBudgetBtn" type="button" style="display:none">Delete budget</button>
    </div>
  </form>

  <!-- Cash flow & spending: one heading for the 3-month trend and this month's spending -->
  <div class="section-label-row" id="monthlyReviewSection" style="margin-top:24px">
    <h2 class="section-label">Cash flow &amp; spending</h2>
    <span class="dash-card-sub" id="moneyFreshness">Based on your records</span>
  </div>
  <p class="dash-card-sub" id="reviewBudgetEcho" hidden style="margin:-4px 0 12px" aria-live="polite"></p>
  <div id="monthlyReview">
    <div class="dash-grid" id="cashflowSection" aria-label="This month's cash flow">
      <div class="dash-card dash-card-wide">
        <div class="dash-card-head">
          <span class="dash-card-title">This month</span>
          <span class="dash-card-sub" id="monthLabel"></span>
        </div>
        <div class="dash-row">
          <div class="dash-mini">
            <span class="dash-mini-label">Income</span>
            <span class="dash-mini-val positive" id="monthIncome">₹0</span>
          </div>
          <div class="dash-mini">
            <span class="dash-mini-label">Expenses</span>
            <span class="dash-mini-val negative" id="monthExpense">₹0</span>
          </div>
        </div>
        <div class="dash-mini" style="margin-top:8px">
          <span class="dash-mini-label">Net</span>
          <span class="dash-mini-val" id="monthNet">₹0</span>
        </div>
      </div>
    </div>

    <!-- Descriptive cash-flow health from three complete, recorded months only -->
    <div class="section-label-row" id="cashflowHealthSection" style="margin-top:16px">
      <h3 class="section-label">3-month trend</h3>
      <span class="dash-card-sub">Three complete months · on-device</span>
    </div>
    <div class="dash-card cashflow-health-card" aria-labelledby="cashflowHealthTitle">
      <div class="dash-card-head">
        <span class="dash-card-title" id="cashflowHealthTitle">Cash-flow health</span>
        <span class="dash-card-sub" id="cashflowHealthStatus" role="status" aria-live="polite">Checking your records on this device…</span>
      </div>
      <div class="cashflow-health-bands" role="group" aria-label="Recorded cash-flow bands">
        <span class="cashflow-health-chip" id="cashflowHealthSavingsBand" data-band="">Savings · —</span>
        <span class="cashflow-health-chip" id="cashflowHealthVolatilityBand" data-band="">Volatility · —</span>
      </div>
      <dl class="cashflow-health-metrics">
        <div>
          <dt>Savings rate</dt>
          <dd class="cashflow-health-metric-value" id="cashflowHealthSavingsRate">—</dd>
        </div>
        <div>
          <dt>Volatility</dt>
          <dd class="cashflow-health-metric-value" id="cashflowHealthVolatility">—</dd>
        </div>
      </dl>
      <p class="dash-card-sub cashflow-health-subtitle">Monthly averages · three complete months</p>
      <dl class="cashflow-health-averages">
        <div>
          <dt>Income</dt>
          <dd class="cashflow-health-value" id="cashflowHealthAvgIncome">—</dd>
        </div>
        <div>
          <dt>Expenses</dt>
          <dd class="cashflow-health-value" id="cashflowHealthAvgExpenses">—</dd>
        </div>
        <div>
          <dt>Net</dt>
          <dd class="cashflow-health-value" id="cashflowHealthAvgNet">—</dd>
        </div>
      </dl>
      <ul class="cashflow-health-months" id="cashflowHealthMonths" role="list">
        <li class="empty-state">Checking your records on this device…</li>
      </ul>
      <p class="dash-card-sub cashflow-health-note" id="cashflowHealthNote"></p>
      <div class="error" id="cashflowHealthError" role="alert" aria-live="polite"></div>
      <details class="cashflow-health-disclosure">
        <summary>Why am I seeing this?</summary>
        <p class="dash-card-sub">This card uses recorded encrypted transactions from this device and covers three complete months only. It is descriptive, based on your recorded encrypted transactions on this device. Nothing is uploaded. Any in-page links offered here stay on this page and lead only to your budget or transactions.</p>
      </details>
    </div>

    <!-- Spending insights -->
    <div class="section-label-row" id="spendingSection" style="margin-top:16px">
      <h3 class="section-label">Where it went</h3>
      <span class="dash-card-sub">Selected month · on-device</span>
    </div>
    <div class="dash-card">
      <div class="dash-card-head">
        <div class="month-nav">
          <button class="budget-nav" id="insightPrev" type="button" aria-label="Previous month">&#8249;</button>
          <span class="budget-month" id="insightMonthLabel"></span>
          <button class="budget-nav" id="insightNext" type="button" aria-label="Next month">&#8250;</button>
          <button class="budget-today" id="insightToday" type="button">This month</button>
        </div>
        <button class="pencil-btn" id="editInsightsPencil" type="button" aria-label="Add transaction" title="Add transaction"><span class="pencil-glyph" aria-hidden="true">+</span> <span class="pencil-label">Add</span></button>
      </div>
      <div class="dash-row" style="margin-bottom:16px">
        <div class="dash-mini">
          <span class="dash-mini-label">Total spent</span>
          <span class="dash-mini-val" id="insightTotal">₹0.00</span>
        </div>
        <div class="dash-mini">
          <span class="dash-mini-label">Top category</span>
          <span class="dash-mini-val" id="insightTop">—</span>
        </div>
        <div class="dash-mini">
          <span class="dash-mini-label">Daily average</span>
          <span class="dash-mini-val" id="insightDaily">₹0.00</span>
        </div>
        <div class="dash-mini">
          <span class="dash-mini-label">Month over month</span>
          <span class="dash-mini-val" id="insightChange">No prior month</span>
        </div>
      </div>
      <div class="insight-grid">
        <div>
          <p class="insight-title">By category</p>
          <div class="donut-wrap">
            <svg class="donut" id="insightChart" viewBox="0 0 180 180" role="img" aria-label="Spending by category"></svg>
            <div class="donut-center" id="insightChartCenter"></div>
          </div>
          <div class="insight-legend" id="insightLegend"></div>
        </div>
        <div>
          <p class="insight-title">Last 6 months</p>
          <div class="trend" id="insightTrend" role="img" aria-label="Monthly spending trend"></div>
        </div>
      </div>
    </div>
  </div>

  <!-- Things needing attention: alerts, check-up and review questions in one block -->
  <div id="attentionSection">
  <div class="section-label-row" style="margin-top:24px">
    <h2 class="section-label">Things needing attention</h2>
    <span class="dash-card-sub">On this device</span>
  </div>

  <!-- Local-only alerts derived from the records already saved on this device -->
  <div class="section-label-row" id="alertsSection" style="margin-top:8px">
    <h3 class="section-label">Alerts</h3>
    <span class="dash-card-sub" id="alertsUpdated">Based on your records</span>
  </div>
  <div class="dash-card" aria-labelledby="alertsTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="alertsTitle">Needs attention</span>
      <span class="alert-count dash-card-sub" id="alertsCount" role="status" aria-live="polite">Local only</span>
    </div>
    <div id="alertsList"><p class="dash-card-sub">Checking your records on this device…</p></div>
    <details class="alert-disclosure">
      <summary>Why am I seeing this?</summary>
      <p class="dash-card-sub">These alerts are generated on this device from your own saved records. Nothing is uploaded. They are planning signals to help you review your money. A category spike means spend so far this month is more than twice the median of the last three complete months, with at least ₹1,000 more than that median. The current month is still in progress.</p>
    </details>
  </div>

  <!-- Read-only, on-device review prompts from saved records (v59) -->
  <div class="section-label-row" id="checkupSection" style="margin-top:16px">
    <h3 class="section-label">Transaction check-up</h3>
    <span class="dash-card-sub">On-device review only</span>
  </div>
  <div class="dash-card" aria-labelledby="checkupTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="checkupTitle">Review prompts</span>
      <span class="dash-card-sub" id="checkupStatus" role="status" aria-live="polite">Checking your records on this device…</span>
    </div>
    <div id="checkupList"><p class="dash-card-sub">Checking your records on this device…</p></div>
    <details class="checkup-disclosure">
      <summary>Why am I seeing this?</summary>
      <p class="dash-card-sub">This check-up is generated on this device from your saved records. It is a review prompt. Nothing is uploaded. Duplicates look for the same account, category, note and amount within 7 days; detected recurring charges are excluded. A recurring payment is flagged stale 14 days after its expected date.</p>
    </details>
  </div>

  <!-- Read-only questions chosen from the records already saved on this device -->
  <div class="decision-prompts" id="decisionPrompts" role="group" aria-labelledby="decisionPromptsTitle" hidden>
    <div class="section-label-row">
      <h3 class="section-label" id="decisionPromptsTitle">Questions worth reviewing</h3>
      <span class="dash-card-sub" id="decisionPromptsStatus">Local only · no advice</span>
    </div>
    <div class="decision-grid" id="decisionPromptCards"></div>
    <details class="decision-disclosure">
      <summary>Where do these numbers come from?</summary>
      <p class="dash-card-sub">Each question uses only records saved on this device and lists the exact inputs used under “Show the inputs”. Nothing is uploaded or shared. These review questions use only records saved on this device.</p>
    </details>
  </div>

  </div>

  <!-- On-device cash-flow planning (detail below the review) -->
  <div class="section-label-row" id="outlookSection" style="margin-top:24px">
    <h3 class="section-label">90-day outlook</h3>
    <span class="dash-card-sub" id="outlookUpdated">Based on your records</span>
  </div>
  <div class="dash-grid" aria-label="Cash-flow outlook and weekly briefing">
    <div class="dash-card dash-card-wide">
      <div class="dash-card-head">
        <span class="dash-card-title" id="forecastRunway">Cash-flow runway</span>
        <span class="dash-card-sub">Projected from your own data · no upload</span>
      </div>
      <div class="dash-row">
        <div class="dash-mini">
          <span class="dash-mini-label">Safe to spend this week</span>
          <span class="dash-mini-val positive" id="outlookSafe">—</span>
        </div>
        <div class="dash-mini">
          <span class="dash-mini-label">Balance after 90 days</span>
          <span class="dash-mini-val" id="outlookEnd">—</span>
        </div>
        <div class="dash-mini">
          <span class="dash-mini-label">First low-balance date</span>
          <span class="dash-mini-val" id="outlookLow">—</span>
        </div>
      </div>
      <div id="forecastSpark" aria-hidden="true"></div>
      <p class="dash-card-sub" id="forecastAssumptions">Loading assumptions…</p>
      <details>
        <summary>Why am I seeing this?</summary>
        <p class="dash-card-sub">The projection uses your saved account balances, income and expense history, loans and detected recurring payments. It is a planning estimate based on your saved data. Nothing in this card leaves your device.</p>
      </details>
    </div>

    <div class="dash-card">
      <div class="dash-card-head">
        <span class="dash-card-title">Weekly briefing</span>
        <span class="dash-card-sub">On this device</span>
      </div>
      <div id="briefingCards"></div>
    </div>

    <div class="dash-card dash-card-wide">
      <div class="dash-card-head">
        <span class="dash-card-title">Recurring commitments</span>
        <span class="dash-card-sub">Detected from expenses you already recorded</span>
      </div>
      <div id="recurringList"></div>
    </div>
  </div>

  <!-- Accounts -->
  <div class="section-label-row" id="accountsSection" style="margin-top:24px">
    <span class="section-label">Accounts</span>
    <span style="display:flex;gap:6px;align-items:center">
      <button class="import-btn" id="importAccountsBtn" type="button" aria-label="Import statement into accounts">Import</button>
      <button type="button" class="investment-type-add" data-add-account="bank" aria-label="Add bank account" title="Add bank account" aria-haspopup="dialog">+</button>
      <button class="pencil-btn" id="addAccountPencil" type="button" aria-label="Add account" title="Add account" aria-haspopup="dialog"><span class="pencil-glyph" aria-hidden="true">+</span> <span class="pencil-label">Add</span></button>
    </span>
  </div>
  <div class="dash-card">
    <div id="accountsList" class="accounts-list">
      <p class="empty-state">No accounts yet. <button type="button" class="empty-state-action" data-add-account-cta="bank">Add one</button> to get started.</p>
    </div>
    <button class="outline" id="addAccountBtn" style="margin-top:12px" aria-controls="accountForm" aria-haspopup="dialog">+ Add account</button>
  </div>

  <!-- Add / edit account form (hidden) -->
  <form class="form-card" id="accountForm" style="display:none;margin-top:12px">
    <h3 id="accountFormTitle" style="margin:0 0 12px">New account</h3>
    <div class="form-fields cols-3">
      <div class="form-group">
        <label for="accName">Name</label>
        <input type="text" id="accName" placeholder="HDFC Savings">
      </div>
      <div class="form-group">
        <label for="accType">Type</label>
        <select id="accType">
          <option value="bank">Bank account</option>
          <option value="cash">Cash</option>
          <option value="credit">Credit card</option>
        </select>
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="accBalance">Balance</label>
        <input type="number" id="accBalance" placeholder="0" step="0.01">
      </div>
    </div>
    <div class="error" id="accountError" role="alert" aria-live="polite"></div>
    <div style="display:flex;gap:12px">
      <button class="calc-btn" id="saveAccountBtn" type="submit">Save</button>
      <button class="outline" id="cancelAccountBtn" type="button">Cancel</button>
    </div>
  </form>

  <!-- Transactions -->
  <div class="section-label-row" id="transactionsSection" style="margin-top:24px">
    <span class="section-label">Transactions</span>
    <span class="tx-head-actions">
      <button class="import-btn" id="quickAddTxBtn" type="button" data-quick-add="type" aria-label="Quick add a transaction by typing one line" aria-haspopup="dialog">Quick add</button>
      <button class="import-btn" id="pasteSmsTxBtn" type="button" data-quick-add="sms" aria-label="Paste bank or UPI SMS messages" aria-haspopup="dialog">Paste SMS</button>
      <button class="import-btn" id="importTxBtn" type="button" aria-label="Import statement into transactions">Import</button>
      <button class="pencil-btn" id="addTxPencil" type="button" aria-label="Add transaction" title="Add transaction"><span class="pencil-glyph" aria-hidden="true">+</span> <span class="pencil-label">Add</span></button>
    </span>
  </div>
  <div class="dash-card">
    <details class="tx-filters" id="txFilters">
      <summary>Filters</summary>
      <div class="tx-toolbar">
        <label class="tx-filter"><span>Search</span><input type="search" id="txSearch" placeholder="Category, note or amount"></label>
        <label class="tx-filter"><span>Type</span><select id="txTypeFilter"><option value="all">All types</option><option value="income">Income</option><option value="expense">Expense</option></select></label>
        <label class="tx-filter"><span>Account</span><select id="txAccountFilter"><option value="all">All accounts</option></select></label>
        <label class="tx-filter"><span>Category</span><select id="txCategoryFilter"><option value="all">All categories</option></select></label>
        <label class="tx-filter"><span>Month</span><select id="txMonthFilter"><option value="all">All months</option></select></label>
        <button class="outline tx-reset" id="txReset" type="button" hidden>Reset</button>
      </div>
    </details>
    <div id="txList" class="tx-list" tabindex="-1">
      <p class="empty-state">No transactions yet. <button type="button" class="empty-state-action" data-add-tx>Add your first transaction</button>.</p>
    </div>
    <p class="error" id="txDeleteError" role="alert" hidden></p>
    <div class="tx-footer">
      <span class="dash-card-sub" id="txCount" aria-live="polite"></span>
      <button class="outline" id="txShowAll" type="button" hidden>Show all</button>
    </div>
    <p class="dash-card-sub tx-rules-nudge" id="txRulesNudge" role="status" aria-live="polite" hidden></p>
    <button class="outline" id="addTxBtn" style="margin-top:12px" aria-controls="txForm" aria-expanded="false">+ Add transaction</button>
  </div>

  <!-- Add / edit transaction form (hidden) -->
  <form class="form-card" id="txForm" style="display:none;margin-top:12px">
    <h3 id="txFormTitle" style="margin:0 0 12px">New transaction</h3>
    <div class="form-fields cols-3">
      <div class="form-group">
        <label for="txType">Type</label>
        <select id="txType">
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </select>
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="txAmount">Amount</label>
        <input type="number" id="txAmount" placeholder="0" step="0.01" min="0">
      </div>
      <div class="form-group">
        <label for="txAccount">Account</label>
        <select id="txAccount"></select>
      </div>
      <div class="form-group">
        <label for="txDate">Date</label>
        <input type="date" id="txDate">
      </div>
      <div class="form-group">
        <label for="txCategory">Category</label>
        <select id="txCategory">
          <option value="food">Food & dining</option>
          <option value="transport">Transport</option>
          <option value="shopping">Shopping</option>
          <option value="bills">Bills & utilities</option>
          <option value="health">Health</option>
          <option value="entertainment">Entertainment</option>
          <option value="salary">Salary</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div class="form-group">
        <label for="txNote">Note</label>
        <input type="text" id="txNote" placeholder="Optional">
      </div>
      <div class="form-group">
        <label for="txGoal">Towards goal <span class="opt-label">(optional)</span></label>
        <select id="txGoal">
          <option value="">None</option>
        </select>
      </div>
    </div>
    <div class="error" id="txError" role="alert" aria-live="polite"></div>
    <div style="display:flex;gap:12px">
      <button class="calc-btn" id="saveTxBtn" type="submit">Save</button>
      <button class="outline" id="cancelTxBtn" type="button">Cancel</button>
    </div>
  </form>

  <!-- Imports create records, so they live with the records they write. -->
  <div class="section-label-row" id="importsSection" style="margin-top:24px">
    <h2 class="section-label">Import records</h2>
    <span class="dash-card-sub">On-device only · nothing uploaded</span>
  </div>
  <div class="dash-card" aria-labelledby="importsTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="importsTitle">Bring records in</span>
      <span class="dash-card-sub">Statements and encrypted backups</span>
    </div>
    <p class="dash-card-sub">A statement becomes accounts, transactions, loans or holdings only after you review every row; an encrypted backup restores the records it contains. Both are read in this browser, and nothing is written until you confirm.</p>
    <div class="dash-actions">
      <button class="outline" id="importStatementBtn" type="button">Import a statement</button>
      <button class="outline" id="importEncryptedBtn" type="button">Restore encrypted backup</button>
      <input type="file" id="importEncryptedFile" accept=".json" style="display:none">
    </div>
  </div>

  <!-- Encrypted backup import: choose a file, then supply the secret locally -->
  <div class="form-card" id="encryptedImportForm" style="display:none;margin-top:12px" aria-labelledby="encryptedImportTitle">
    <h3 id="encryptedImportTitle" style="margin:0 0 12px">Import encrypted backup</h3>
    <p class="dash-card-sub" id="encryptedImportFileHelp" role="status" aria-live="polite" style="margin-bottom:12px"></p>
    <div class="form-group">
      <label for="encryptedImportSecret">Passphrase</label>
      <input type="password" id="encryptedImportSecret" autocomplete="off" spellcheck="false" aria-describedby="encryptedImportHelp">
      <p class="opt-label" id="encryptedImportHelp">Used only in this browser to decrypt the file. Nothing is uploaded.</p>
    </div>
    <div class="error" id="encryptedImportStatus" role="alert" aria-live="polite"></div>
    <div style="display:flex;gap:12px;margin-top:12px">
      <button class="calc-btn" id="confirmEncryptedImportBtn" type="button">Decrypt and import</button>
      <button class="outline" id="cancelEncryptedImportBtn" type="button">Cancel</button>
    </div>
  </div>

  <!-- Local custom reports built from decrypted transactions on this device -->
  <div class="section-label-row" id="reportsSection" style="margin-top:24px">
    <h2 class="section-label">Custom reports</h2>
    <span class="dash-card-sub">Local filters and CSV export</span>
  </div>
  <div class="dash-card" aria-labelledby="reportsTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="reportsTitle">Build a report</span>
      <span class="dash-card-sub">Local only · no upload</span>
    </div>
    <p class="dash-card-sub" id="reportsHint">Reports are built from decrypted transactions on this device. Saved views are encrypted locally. CSV is plaintext: it is generated and downloaded locally and is never uploaded.</p>
    <div class="report-presets" id="reportPresets" role="group" aria-label="Report presets" aria-describedby="reportsHint">
      <button type="button" class="outline report-preset" data-report-preset="month-spend">This month's spend</button>
      <button type="button" class="outline report-preset" data-report-preset="category-trend">Category trend (90 days)</button>
      <button type="button" class="outline report-preset" data-report-preset="account-statement">Account statement</button>
    </div>
    <div class="report-controls">
      <div class="report-field"><label for="reportFrom">From</label><input type="date" id="reportFrom" aria-describedby="reportsHint"></div>
      <div class="report-field"><label for="reportTo">To</label><input type="date" id="reportTo" aria-describedby="reportsHint"></div>
      <div class="report-field"><label for="reportAccount">Account</label><select id="reportAccount" aria-describedby="reportsHint"><option value="">All accounts</option></select></div>
      <div class="report-field"><label for="reportCategory">Category</label><select id="reportCategory" aria-describedby="reportsHint"><option value="">All categories</option></select></div>
      <div class="report-field"><label for="reportType">Type</label><select id="reportType" aria-describedby="reportsHint"><option value="">All types</option><option value="income">Income</option><option value="expense">Expense</option></select></div>
      <div class="report-field"><label for="reportGroup">Group by</label><select id="reportGroup" aria-describedby="reportsHint"><option value="category" selected>Category</option><option value="account">Account</option><option value="month">Month</option><option value="type">Type</option></select></div>
      <button type="button" class="calc-btn" id="reportApplyBtn" aria-describedby="reportsHint">Apply filters</button>
      <div class="report-field"><label for="reportName">Saved view name</label><input type="text" id="reportName" maxlength="60" placeholder="Saved view name" aria-describedby="reportsHint"></div>
      <button type="button" class="calc-btn" id="reportSaveBtn" aria-describedby="reportsHint">Save view</button>
      <button type="button" class="calc-btn" id="reportExportBtn" aria-describedby="reportsHint">Export CSV</button>
    </div>
    <p class="error" id="reportError" role="alert" aria-live="polite"></p>
    <p class="dash-card-sub" id="reportStatus" role="status" aria-live="polite"></p>
    <div id="reportTotals" class="report-totals"></div>
    <div id="reportGroups" class="report-groups"></div>
    <div id="reportPreview" class="report-preview"></div>
    <div id="reportViews" class="report-views"></div>
    <details class="report-disclosure">
      <summary>How are reports handled?</summary>
      <p class="dash-card-sub">Records are decrypted only in the browser. Filters and saved views never leave this device. CSV is plaintext and may include notes; a confirmation is required before download. Nothing is uploaded and no analytics event is sent.</p>
    </details>
  </div>

  <!-- On-device categorisation rules: literal statement text mapped to a category -->
  <div class="section-label-row" id="rulesSection" style="margin-top:24px">
    <h2 class="section-label">Categorisation rules</h2>
    <span class="dash-card-sub">Local, literal text matches</span>
  </div>
  <div class="dash-card" aria-labelledby="rulesTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="rulesTitle">Saved rules</span>
      <span class="dash-card-sub">Encrypted on this device</span>
    </div>
    <p class="dash-card-sub" id="rulesHint">Local, literal text matches only. Rules suggest a category while you review statement rows; nothing is saved until you choose Save.</p>
    <form class="rule-controls" id="ruleForm" novalidate>
      <div class="rule-field">
        <label for="rulePattern">Statement text</label>
        <input type="text" id="rulePattern" maxlength="80" placeholder="e.g. Salary credit" autocomplete="off" spellcheck="false" aria-describedby="rulesHint">
      </div>
      <div class="rule-field">
        <label for="ruleCategory">Category</label>
        <select id="ruleCategory" aria-describedby="rulesHint">
          <option value="">Choose a category</option>
          <option value="salary">Salary</option>
          <option value="food">Food &amp; dining</option>
          <option value="transport">Transport</option>
          <option value="shopping">Shopping</option>
          <option value="bills">Bills &amp; utilities</option>
          <option value="health">Health</option>
          <option value="entertainment">Entertainment</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div class="rule-field">
        <label for="ruleType">Applies to</label>
        <select id="ruleType" aria-describedby="rulesHint">
          <option value="any">Any type</option>
          <option value="income">Income only</option>
          <option value="expense">Expense only</option>
        </select>
      </div>
      <div class="rule-field">
        <label for="rulePriority">Priority</label>
        <input type="number" id="rulePriority" min="0" max="100" step="1" value="0" inputmode="numeric" aria-describedby="rulesHint">
      </div>
      <button type="submit" class="calc-btn" id="ruleSaveBtn">Save rule</button>
    </form>
    <p class="error" id="ruleError" role="alert" aria-live="polite"></p>
    <p class="dash-card-sub" id="ruleStatus" role="status" aria-live="polite"></p>
    <div id="ruleList" class="rule-list"><p class="empty-state">No rules yet. Add a rule to suggest categories from statement text.</p></div>
    <details class="rule-disclosure">
      <summary>How rules work</summary>
      <p class="dash-card-sub">A rule matches literal statement text, case-insensitively: it is not a regular expression and supports no wildcards. Rules only suggest a category while you review rows, and you decide whether to save anything. Rules are encrypted on this device and never uploaded.</p>
    </details>
  </div>

  <!-- Decrypt-only household preview: two encrypted backups merged in memory -->
  <div class="section-label-row" id="householdSection" style="margin-top:24px">
    <h2 class="section-label" id="householdTitle">Household preview</h2>
    <span class="dash-card-sub">Decrypt-only · local preview</span>
  </div>
  <div class="dash-card" aria-labelledby="householdTitle">
    <div class="dash-card-head">
      <span class="dash-card-title">Joint household view</span>
      <span class="dash-card-sub">In memory only · no writes</span>
    </div>
    <p class="dash-card-sub" id="householdHint">Decrypt-only preview: choose two encrypted backups and enter each passphrase. Both backups are decrypted in this browser and merged in memory for this preview only. Nothing is saved, exported or uploaded, and file names are never shown.</p>
    <div class="household-controls">
      <div class="household-field">
        <label for="householdFileA">First encrypted backup</label>
        <input type="file" id="householdFileA" accept=".json,application/json" aria-describedby="householdHint">
      </div>
      <div class="household-field">
        <label for="householdSecretA">Passphrase for first backup</label>
        <input type="password" id="householdSecretA" autocomplete="off" spellcheck="false" aria-describedby="householdHint">
      </div>
      <div class="household-field">
        <label for="householdFileB">Second encrypted backup</label>
        <input type="file" id="householdFileB" accept=".json,application/json" aria-describedby="householdHint">
      </div>
      <div class="household-field">
        <label for="householdSecretB">Passphrase for second backup</label>
        <input type="password" id="householdSecretB" autocomplete="off" spellcheck="false" aria-describedby="householdHint">
      </div>
      <button type="button" class="calc-btn" id="householdPreviewBtn">Preview household</button>
      <button type="button" class="outline" id="householdClearBtn">Clear preview</button>
    </div>
    <p class="error" id="householdError" role="alert" aria-live="polite"></p>
    <p class="dash-card-sub" id="householdStatus" role="status" aria-live="polite"></p>
    <div id="householdResults" hidden>
      <div class="household-metrics" id="householdMetrics"></div>
      <div class="household-breakdown" id="householdBreakdown"></div>
    </div>
    <details class="household-disclosure">
      <summary>How is this preview handled?</summary>
      <p class="dash-card-sub">Each backup is decrypted locally with the passphrase you enter. The two plaintext payloads are combined in memory, only aggregate figures are shown here, and the combined records are discarded when you clear the preview. Nothing is saved, exported, uploaded or sent to analytics. File names, account names, notes and record identifiers are never displayed.</p>
    </details>
  </div>

  <!-- Goals -->
  <div class="section-label-row" id="goalsSection" style="margin-top:24px">
    <span class="section-label">Goals</span>
    <span style="display:flex;gap:6px;align-items:center">
      <a class="row-action sm" href="#documentVaultSection" aria-label="Open the document vault for goals">Docs</a>
      <button class="pencil-btn" id="addGoalPencil" type="button" aria-label="Add goal" title="Add goal"><span class="pencil-glyph" aria-hidden="true">+</span> <span class="pencil-label">Add</span></button>
    </span>
  </div>
  <div class="dash-card">
    <div id="goalList" class="goal-list">
      <p class="empty-state">No goals yet. <button type="button" class="empty-state-action" data-add-goal>Add a savings target</button> to track your progress.</p>
    </div>
    <button class="outline" id="addGoalBtn" style="margin-top:12px" aria-controls="goalForm" aria-expanded="false">+ Add goal</button>
  </div>

  <!-- Add / edit goal form (hidden) -->
  <form class="form-card" id="goalForm" style="display:none;margin-top:12px">
    <h3 id="goalFormTitle" style="margin:0 0 12px">New goal</h3>
    <div class="form-fields cols-3">
      <div class="form-group">
        <label for="goalName">Name</label>
        <input type="text" id="goalName" placeholder="Emergency fund">
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="goalTarget">Target amount</label>
        <input type="number" id="goalTarget" placeholder="200000" step="0.01" min="0">
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="goalSaved">Saved so far</label>
        <input type="number" id="goalSaved" placeholder="0" step="0.01" min="0">
      </div>
      <div class="form-group">
        <label for="goalDate">Target date</label>
        <input type="date" id="goalDate">
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="goalMonthly">Monthly contribution <span class="opt-label">(optional)</span></label>
        <input type="number" id="goalMonthly" placeholder="5000" step="0.01" min="0">
      </div>
    </div>
    <div class="error" id="goalError" role="alert" aria-live="polite"></div>
    <div style="display:flex;gap:12px">
      <button class="calc-btn" id="saveGoalBtn" type="submit">Save</button>
      <button class="outline" id="cancelGoalBtn" type="button">Cancel</button>
    </div>
  </form>

  <!-- Loans -->
  <div class="section-label-row" id="loansSection" style="margin-top:24px">
    <span class="section-label">Loans</span>
    <span style="display:flex;gap:6px;align-items:center">
      <a class="row-action sm" href="#documentVaultSection" aria-label="Open the document vault for loans">Docs</a>
      <button class="import-btn" id="importLoansBtn" type="button" aria-label="Import loan statement">Import</button>
      <button type="button" class="investment-type-add" data-add-loan="home" aria-label="Add home loan" title="Add home loan" aria-haspopup="dialog">+</button>
      <button class="pencil-btn" id="addLoanPencil" type="button" aria-label="Add loan" title="Add loan" aria-haspopup="dialog"><span class="pencil-glyph" aria-hidden="true">+</span> <span class="pencil-label">Add</span></button>
    </span>
  </div>
  <div class="dash-card">
    <div class="dash-row" style="margin-bottom:16px">
      <div class="dash-mini">
        <span class="dash-mini-label">Total outstanding</span>
        <span class="dash-mini-val" id="loanTotalOutstanding">₹0.00</span>
      </div>
      <div class="dash-mini">
        <span class="dash-mini-label">Monthly EMI</span>
        <span class="dash-mini-val" id="loanTotalEmi">₹0.00</span>
      </div>
      <div class="dash-mini">
        <span class="dash-mini-label">Interest left</span>
        <span class="dash-mini-val" id="loanTotalInterest">₹0.00</span>
      </div>
    </div>
    <div id="loanList" class="loan-list">
      <p class="empty-state">No loans yet. Add one to see EMI and payoff estimates.</p>
    </div>
    <button class="outline" id="addLoanBtn" style="margin-top:12px" aria-controls="loanForm" aria-haspopup="dialog">+ Add loan</button>
  </div>

  <!-- Add / edit loan form (hidden) -->
  <form class="form-card" id="loanForm" style="display:none;margin-top:12px">
    <h3 id="loanFormTitle" style="margin:0 0 12px">New loan</h3>
    <div class="form-fields cols-3">
      <div class="form-group">
        <label for="loanName">Name</label>
        <input type="text" id="loanName" placeholder="Home loan">
      </div>
      <div class="form-group">
        <label for="loanType">Type</label>
        <select id="loanType">
          <option value="home">Home</option>
          <option value="car">Car</option>
          <option value="education">Education</option>
          <option value="personal">Personal</option>
          <option value="credit">Credit card</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="loanPrincipal">Outstanding principal</label>
        <input type="number" id="loanPrincipal" placeholder="500000" step="0.01" min="0">
      </div>
      <div class="form-group">
        <label for="loanRate">Annual interest rate <span class="opt-label">(%)</span></label>
        <input type="number" id="loanRate" placeholder="8.5" step="0.01" min="0">
      </div>
      <div class="form-group">
        <label for="loanMonths">Months remaining</label>
        <input type="number" id="loanMonths" placeholder="120" step="1" min="1">
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="loanEmi">Monthly EMI <span class="opt-label">(optional)</span></label>
        <input type="number" id="loanEmi" placeholder="Calculated" step="0.01" min="0">
      </div>
      <div class="form-group">
        <label for="loanStart">Start date <span class="opt-label">(optional)</span></label>
        <input type="date" id="loanStart">
      </div>
    </div>
    <div class="error" id="loanError" role="alert" aria-live="polite"></div>
    <div style="display:flex;gap:12px">
      <button class="calc-btn" id="saveLoanBtn" type="submit">Save</button>
      <button class="outline" id="cancelLoanBtn" type="button">Cancel</button>
    </div>
  </form>

  <!-- Debt payoff planner: estimates computed here from this device's loans only -->
  <div class="section-label-row" id="debtPlannerSection" style="margin-top:24px">
    <span class="section-label">Debt payoff planner</span>
    <span class="dash-card-sub">Local estimates from your loans</span>
  </div>
  <div class="dash-card" aria-labelledby="debtPlannerTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="debtPlannerTitle">Payoff scenarios</span>
    </div>
    <div class="debt-controls">
      <label for="debtExtraPayment">Extra monthly payment</label>
      <input type="number" id="debtExtraPayment" min="0" step="any" value="0" inputmode="decimal" aria-describedby="debtExtraHelp">
      <button type="button" class="calc-btn" id="debtCompareBtn">Compare plans</button>
    </div>
    <p class="dash-card-sub" id="debtExtraHelp">Added on top of your current EMIs. Leave at 0 to compare strategies alone.</p>
    <div class="error" id="debtPlanError" role="alert"></div>
    <p class="dash-card-sub" id="debtPlanSummary" role="status" aria-live="polite"></p>
    <div id="debtPlanResults"></div>
    <details>
      <summary>How are these estimates calculated?</summary>
      <p class="dash-card-sub">These scenarios are calculated on this device from your own saved loan records. Nothing is uploaded. They assume fixed interest rates and that you continue paying your current EMIs.</p>
    </details>
  </div>

  <!-- Investments -->
  <div class="section-label-row" id="holdingsSection" style="margin-top:24px">
    <span class="section-label">Investments</span>
    <span style="display:flex;gap:6px;align-items:center">
      <a class="row-action sm" href="#documentVaultSection" aria-label="Open the document vault for investments">Docs</a>
      <button class="import-btn" id="importHoldingsBtn" type="button" aria-label="Import PPF or EPF statement">Import</button>
      <button class="pencil-btn" id="addHoldingPencil" type="button" aria-label="Add holding" title="Add holding" aria-haspopup="dialog"><span class="pencil-glyph" aria-hidden="true">+</span> <span class="pencil-label">Add</span></button>
    </span>
  </div>

  <!-- One row per investment type, including the ones with nothing invested -->
  <div class="dash-card">
    <div class="dash-card-head">
      <span class="dash-card-title">Your investments</span>
      <span class="dash-card-sub">Every option · add with +</span>
    </div>
    <div id="investmentTypeList" class="investment-type-list"><p class="empty-state">Loading investments…</p></div>
  </div>

  <div class="dash-card">
    <div class="dash-card-head">
      <span class="dash-card-title">Portfolio</span>
      <span class="dash-card-sub" id="holdingCount">0 holdings</span>
    </div>
    <div class="dash-row" style="margin-bottom:16px">
      <div class="dash-mini">
        <span class="dash-mini-label">Current value</span>
        <span class="dash-mini-val" id="holdingValue">₹0.00</span>
      </div>
      <div class="dash-mini">
        <span class="dash-mini-label">Invested</span>
        <span class="dash-mini-val" id="holdingInvested">₹0.00</span>
      </div>
      <div class="dash-mini">
        <span class="dash-mini-label">Gain / loss</span>
        <span class="dash-mini-val" id="holdingGain">₹0.00</span>
      </div>
      <div class="dash-mini">
        <span class="dash-mini-label">Tax savers</span>
        <span class="dash-mini-val" id="holdingTaxSaving">None yet</span>
      </div>
    </div>
    <div id="holdingMix"></div>
    <div id="holdingList" class="holding-list" style="margin-top:16px"></div>
    <div class="dash-actions">
      <button class="outline" id="addHoldingBtn" style="margin-top:12px" aria-controls="holdingForm" aria-haspopup="dialog">+ Add holding</button>
    </div>
  </div>

  <!-- Add / edit holding form (hidden) -->
  <form class="form-card" id="holdingForm" style="display:none;margin-top:12px">
    <h3 id="holdingFormTitle" style="margin:0 0 12px">New holding</h3>
    <p class="dash-card-sub" style="margin-bottom:16px">Track what you own and how it is performing. Tax-saving types feed your plan allocation.</p>
    <div class="form-fields cols-3">
      <div class="form-group">
        <label for="holdingName">Name</label>
        <input type="text" id="holdingName" placeholder="e.g. Nifty 50 Index Fund">
      </div>
      <div class="form-group">
        <label for="holdingType">Type</label>
        <select id="holdingType">
          <option value="equity">Equity &amp; funds</option>
          <option value="debt">Debt &amp; deposits</option>
          <option value="elss">ELSS</option>
          <option value="epf">EPF / PF</option>
          <option value="ppf">PPF</option>
          <option value="nps">NPS</option>
          <option value="gold">Gold</option>
          <option value="cash">Cash</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="holdingInvestedInput">Amount invested</label>
        <input type="number" id="holdingInvestedInput" step="0.01" min="0" placeholder="0">
      </div>
      <div class="form-group input-suffix" data-suffix="&#8377;">
        <label for="holdingCurrent">Current value</label>
        <input type="number" id="holdingCurrent" step="0.01" min="0" placeholder="0">
      </div>
      <div class="form-group">
        <label for="holdingNote">Note <span class="opt-label">(optional)</span></label>
        <input type="text" id="holdingNote" placeholder="Platform, folio...">
      </div>
    </div>
    <div class="error" id="holdingError" role="alert" aria-live="polite"></div>
    <div style="display:flex;gap:12px">
      <button class="calc-btn" id="saveHoldingBtn" type="submit">Save</button>
      <button class="outline" id="cancelHoldingBtn" type="button">Cancel</button>
      <button class="outline" id="deleteHoldingBtn" type="button" style="display:none">Delete holding</button>
    </div>
  </form>

  <!-- Allocation check: illustrative bucket ranges from saved records on this device -->
  <div class="section-label-row" id="allocationSection" style="margin-top:24px">
    <h2 class="section-label">Allocation check</h2>
    <span class="dash-card-sub">Illustrative, on-device</span>
  </div>
  <div class="dash-card" aria-labelledby="allocationTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="allocationTitle">Bucket ranges</span>
      <span class="dash-card-sub" id="allocationStatus" role="status" aria-live="polite">Checking your records on this device…</span>
    </div>
    <div class="allocation-controls">
      <div class="allocation-field">
        <label for="allocationProfile">Risk profile</label>
        <select id="allocationProfile" aria-describedby="allocationHint">
          <option value="conservative">Conservative</option>
          <option value="regular">Regular</option>
          <option value="aggressive">Aggressive</option>
        </select>
      </div>
    </div>
    <p class="dash-card-sub" id="allocationHint">Choose a profile to compare your saved mix. This is a local what-if: it is not saved.</p>
    <div id="allocationList"><p class="empty-state">Checking your records on this device…</p></div>
    <p class="allocation-note" id="allocationNote"></p>
    <p class="allocation-context" id="allocationContext"></p>
    <p class="error" id="allocationError" role="alert" aria-live="polite"></p>
    <details class="allocation-disclosure">
      <summary>Why am I seeing this?</summary>
      <p class="dash-card-sub">These illustrative ranges are calculated on this device from your saved encrypted records, using the existing planning weights. Nothing is uploaded. Loans and holdings that cannot be classified are shown as context only, never as a recommendation.</p>
    </details>
  </div>

  <!-- Statement import form (hidden, moved into VMModal) -->
  <form class="form-card" id="importForm" style="display:none;margin-top:12px">
    <fieldset class="import-fieldset">
      <legend>1. Statement type</legend>
      <p class="import-summary" id="importTypeHelp">The layout is detected from the file. Unknown layouts are rejected before anything is saved; nothing is written until you confirm the review table.</p>
      <div class="form-group">
        <label for="statementType">Statement type</label>
        <select id="statementType" aria-describedby="importTypeHelp">
          <option value="bank-csv">Bank (savings/current)</option>
          <option value="credit-card-csv">Credit card</option>
          <option value="home-loan-csv">Home loan</option>
          <option value="ppf-csv">PPF</option>
          <option value="epf-csv">EPF</option>
        </select>
      </div>
    </fieldset>
    <fieldset class="import-fieldset">
      <legend>2. Choose file</legend>
      <div class="form-group">
        <label for="statementFile">Statement file (CSV or PDF)</label>
        <input type="file" id="statementFile" accept=".csv,.txt,.pdf" aria-describedby="importFileHelp">
        <p class="import-summary" id="importFileHelp">Maximum 10 MB. Text-based PDFs only; scanned/image-only files are rejected. The file stays in this browser and is never uploaded.</p>
      </div>
      <div class="error" id="importStatusMsg" role="status" aria-live="polite" tabindex="-1"></div>
      <div class="import-mapping" id="importMapping" hidden>
        <p class="import-summary" id="importMappingIntro">Match this file's columns to read it. This happens in your browser; the file is not uploaded or kept.</p>
        <div class="form-group">
          <label for="mapHeaderRow">Row with the column names</label>
          <select id="mapHeaderRow"></select>
        </div>
        <div class="import-map-grid">
          <div class="form-group"><label for="mapDate">Date</label><select id="mapDate" data-map="date"></select></div>
          <div class="form-group"><label for="mapDesc">Description</label><select id="mapDesc" data-map="desc"></select></div>
          <div class="form-group"><label for="mapDebit">Money out (debit)</label><select id="mapDebit" data-map="debit"></select></div>
          <div class="form-group"><label for="mapCredit">Money in (credit)</label><select id="mapCredit" data-map="credit"></select></div>
          <div class="form-group"><label for="mapAmount">Single amount column</label><select id="mapAmount" data-map="amount" aria-describedby="mapAmountHelp"></select></div>
          <div class="form-group"><label for="mapDirection">Dr/Cr column</label><select id="mapDirection" data-map="direction"></select></div>
          <div class="form-group"><label for="mapBalance">Balance (optional)</label><select id="mapBalance" data-map="balance"></select></div>
        </div>
        <p class="import-summary" id="mapAmountHelp">Use Money out and Money in, or one amount column: negative amounts, or a Dr/Cr column, mark money out.</p>
        <div class="error" id="importMappingError" role="alert"></div>
        <button type="button" class="outline" id="mapApplyBtn">Read with these columns</button>
      </div>
      <div class="form-group">
        <label for="statementLocale">Date format</label>
        <select id="statementLocale" aria-describedby="importLocaleHelp">
          <option value="auto">Automatic (worked out from the file)</option>
          <option value="DMY">Day first: DD/MM/YYYY or DD/MM/YY</option>
          <option value="US">Month first: MM/DD/YYYY or MM/DD/YY</option>
        </select>
        <p class="import-summary" id="importLocaleHelp">Automatic reads dates like 2 Nov 2026 or 2026-11-02, and works out the day/month order when any date in the file settles it (such as 15/11/26). If every date could be read either way, such as 03/04/26, choose the order here.</p>
      </div>
    </fieldset>
    <fieldset class="import-fieldset">
      <legend>3. Review and edit</legend>
      <div class="import-summary" id="importSummary" hidden></div>
      <div class="import-warning" id="importWarnings" hidden></div>
      <div class="import-warning" id="importDuplicateWarning" hidden></div>
      <div class="import-preview" id="importPreview"><p class="empty-state">No parsed data yet.</p></div>
    </fieldset>
    <div class="import-actions">
      <button class="calc-btn" id="saveImportBtn" type="button">Save 0 reviewed rows</button>
      <button class="outline" id="undoImportBtn" type="button" hidden>Undo last import</button>
      <button class="outline" id="applyRulesBtn" type="button" disabled aria-describedby="importRulesHint">Apply saved rules</button>
      <button class="outline" id="undoRulesBtn" type="button" hidden aria-describedby="importRulesHint">Undo rule changes</button>
      <button class="outline" id="cancelImportBtn" type="button">Cancel</button>
      <p class="import-summary" id="importRulesHint">Rule matches are only suggestions shown here for your review. Nothing is saved until you choose Save.</p>
    </div>
  </form>

  <!-- Signed-in tools and actionable saved runs -->
  <section class="dash-card" id="myToolsSection" style="margin-top:24px" aria-labelledby="myToolsTitle">
    <div class="dash-card-head">
      <span class="dash-card-title" id="myToolsTitle">Saved runs</span>
      <a class="outline" href="planner/index.html">Open Planner</a>
    </div>
    <p class="dash-card-sub" style="margin-bottom:12px">Open a saved calculation again, apply it to your plan, or remove it.</p>
    <p class="dash-card-sub" id="runsStatus" role="status" aria-live="polite"></p>
    <div id="planRuns" class="runs-list" data-runs-list="dashboard" data-open-base="tools/"><p class="empty-state">Loading saved runs…</p></div>
  </section>

  <!-- Document vault -->
  <div class="section-label-row" id="documentVaultSection" style="margin-top:24px">
    <span class="section-label" id="documentVaultTitle">Document vault</span>
    <span class="dash-card-sub">On-device reminders, not file storage</span>
  </div>
  <div class="dash-card" aria-labelledby="documentVaultTitle">
    <p class="dash-card-sub vault-summary" id="vaultSummary" role="status" aria-live="polite">Checking local records…</p>
    <ul id="vaultList" class="vault-list" role="list">
      <li class="empty-state">Checking local records…</li>
    </ul>
    <button class="outline vault-add" id="addVaultBtn" type="button" style="margin-top:12px" aria-controls="documentVaultForm" aria-haspopup="dialog">+ Add document</button>
    <div class="error" id="documentVaultError" role="alert" aria-live="polite"></div>
  </div>

  <form class="form-card" id="documentVaultForm" style="display:none;margin-top:12px" aria-labelledby="vaultFormTitle" novalidate>
    <h3 id="vaultFormTitle" style="margin:0 0 12px">New document</h3>
    <div class="form-fields cols-2">
      <div class="form-group">
        <label for="vaultTitle">Document name <span aria-hidden="true">*</span></label>
        <input type="text" id="vaultTitle" placeholder="Passport" required maxlength="120">
      </div>
      <div class="form-group">
        <label for="vaultType">Type</label>
        <select id="vaultType">
          <option value="identity">Identity</option>
          <option value="insurance">Insurance</option>
          <option value="investment">Investment</option>
          <option value="property">Property</option>
          <option value="legal">Legal</option>
          <option value="health">Health</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div class="form-group">
        <label for="vaultReference">Document number <span class="opt-label">(optional)</span></label>
        <input type="text" id="vaultReference" maxlength="80">
      </div>
      <div class="form-group">
        <label for="vaultExpiry">Expiry date <span class="opt-label">(optional)</span></label>
        <input type="date" id="vaultExpiry">
      </div>
      <div class="form-group">
        <label for="vaultReminder">Flag as due soon</label>
        <select id="vaultReminder">
          <option value="7">7 days</option>
          <option value="30" selected>30 days</option>
          <option value="60">60 days</option>
          <option value="90">90 days</option>
        </select>
        <p class="opt-label" style="margin-top:4px">Rows turn &quot;Due soon&quot; inside this window.</p>
      </div>
      <div class="form-group" style="grid-column:1/-1">
        <label for="vaultNote">Note <span class="opt-label">(optional)</span></label>
        <textarea id="vaultNote" maxlength="240" rows="3"></textarea>
      </div>
    </div>
    <div class="error" id="vaultFormError" role="alert" aria-live="polite"></div>
    <div class="vault-form-actions">
      <button class="calc-btn" id="saveVaultBtn" type="submit">Save</button>
      <button class="outline vault-cancel" id="cancelVaultBtn" type="button">Cancel</button>
    </div>
  </form>

  <!-- Actions -->
  <div class="dash-actions" id="dataSection">
    <button class="outline" id="lockBtn">Lock</button>
    <button class="outline" id="exportBtn">Download encrypted backup</button>
    <button class="outline" id="importBtn">Import unencrypted backup</button>
    <input type="file" id="importFile" accept=".json" style="display:none">
  </div>

  <div class="error" id="importStatus" role="status" aria-live="polite"></div>

  <!-- One data-health card: record review and backup readiness, both local-only -->
  <div class="section-label-row" id="dataHealthSection" style="margin-top:24px">
    <h2 class="section-label" id="dataHealthTitle">Data health</h2>
    <span class="dash-card-sub">Record review and backup readiness · local only</span>
  </div>
  <div class="dash-card data-health-card" aria-labelledby="dataHealthTitle">
    <!-- On-device data check: review prompts from encrypted records only -->
    <section class="data-health-panel" id="dataCheckSection" aria-labelledby="dataCheckTitle">
      <div class="dash-card-head">
        <h3 class="dash-card-title" id="dataCheckTitle">Data check</h3>
        <span class="dash-card-sub" id="dataCheckStatus" role="status" aria-live="polite">Checking your records on this device…</span>
      </div>
      <ul class="data-check-findings" id="dataCheckFindings" role="list">
        <li class="empty-state">Checking your records on this device…</li>
      </ul>
      <p class="dash-card-sub data-check-note" id="dataCheckNote"></p>
      <div class="error" id="dataCheckError" role="alert" aria-live="polite"></div>
      <details class="data-check-disclosure">
        <summary>Why am I seeing this?</summary>
        <p class="dash-card-sub">These checks run only on this device from your encrypted records. They are review prompts. Nothing is uploaded. No notes, account names, raw ids, filenames or categories are shown here.</p>
      </details>
    </section>

    <!-- Decrypt-only backup readiness check: local summary, no import and no writes -->
    <section class="data-health-panel" id="backupCheckSection" aria-labelledby="backupCheckHead">
      <div class="dash-card-head">
        <h3 class="dash-card-title" id="backupCheckHead">Backup readiness check</h3>
        <span class="dash-card-sub">Decrypt-only · in memory only · no writes</span>
      </div>
      <p class="dash-card-sub" id="backupCheckHint">Choose an encrypted backup and enter its passphrase. The file is decrypted only in this browser; nothing is imported or uploaded, and file names are never shown.</p>
      <div class="backup-check-controls">
        <div class="backup-check-field">
          <label for="backupCheckFile">Encrypted backup</label>
          <input type="file" id="backupCheckFile" accept=".json,application/json" aria-describedby="backupCheckHint">
        </div>
        <div class="backup-check-field">
          <label for="backupCheckSecret">Passphrase</label>
          <input type="password" id="backupCheckSecret" autocomplete="off" spellcheck="false" aria-describedby="backupCheckHint">
        </div>
        <button type="button" class="calc-btn" id="backupCheckBtn">Check backup</button>
        <button type="button" class="outline" id="backupCheckClearBtn">Clear</button>
      </div>
      <p class="dash-card-sub" id="backupCheckStatus" role="status" aria-live="polite" tabindex="-1">Choose an encrypted backup to check.</p>
      <p class="error" id="backupCheckError" role="alert" aria-live="polite" tabindex="-1"></p>
      <div id="backupCheckResults" hidden>
        <ul class="backup-check-findings" id="backupCheckFindings" role="list" aria-live="polite"></ul>
        <p class="dash-card-sub backup-check-note" id="backupCheckNote"></p>
      </div>
      <details class="backup-check-disclosure">
        <summary>How is this handled?</summary>
        <p class="dash-card-sub">Decryption happens only in this browser. The check never claims a backup is recent, never imports records, and shows no names, notes, ids, amounts or dates. Nothing is saved, exported or uploaded.</p>
      </details>
    </section>
  </div>
`;
