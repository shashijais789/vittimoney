// check-static.js — fast, dependency-free release gate.
// Catches the regressions that static HTML/JS must never reintroduce:
// syntax errors, CSP removal, root-absolute links, inline scripts, eval/write
// and whitespace errors in the commit.

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EXPECTED_VERSION = 72;
const SKIP = new Set([
  '.git', 'node_modules', 'playwright-report', 'test-results',
  'vendor', 'check-static.js',
]);
// Modules that must stay pure: they derive results from injected data only.
// Alerts, debt planning and what-if projections are local math, so they may
// never read storage or the network.
const PURE_MODULES = [
  'assets/js/allocation-check.js',
  'assets/js/alerts.js',
  'assets/js/backup-check.js',
  'assets/js/budget-baseline.js',
  'assets/js/calendar-day.js',
  'assets/js/cashflow-health.js',
  'assets/js/category-rules.js',
  'assets/js/data-check.js',
  'assets/js/debt-planner.js',
  'assets/js/goal-pace.js',
  'assets/js/household-merge.js',
  'assets/js/net-worth-trajectory.js',
  'assets/js/overview-next.js',
  'assets/js/report-builder.js',
  'assets/js/scenario-simulator.js',
  'assets/js/session-guard.js',
  'assets/js/statement-parsers.js',
  'assets/js/statement-pdf.js',
  'assets/js/statement-import.js',
  'assets/js/tax-planner.js',
  'assets/js/transaction-checkup.js',
];
const PURE_EXTRA_TOKENS = ['document', 'window', 'setTimeout', 'setInterval', 'Date', 'indexedDB'];
// Documented, per-token exceptions only. These modules were verified to use
// the tokens below for local parsing/UI work, not for network or storage:
//   alerts.js             - input.today may be a Date; parses a local-midnight Date, never reads the clock.
//   statement-parsers.js  - window.crypto.subtle digests uploaded bytes; Dates normalise statement rows.
//   statement-pdf.js      - injects the local pdf.js vendor script via document/window.
//   statement-import.js   - import form UI (document/window) and default report dates.
//   household-merge.js    - parses injected Date instances in options.now; never reads the clock.
const PURE_TOKEN_EXCEPTIONS = {
  'assets/js/alerts.js': ['Date'],
  'assets/js/household-merge.js': ['Date'],
  'assets/js/statement-parsers.js': ['window', 'Date'],
  'assets/js/statement-pdf.js': ['window', 'document'],
  'assets/js/statement-import.js': ['window', 'document', 'Date'],
};

// Match executable code, not comments or literals. The `typeof window`
// guard, window.VM* helper/API bridge and namespace fallback used by the pure
// math modules are allowed; any other window access is a purity regression.
function pureCode(src) {
  return src
    .replace(/\btypeof\s+window\s*[!=]==?\s*(['"])undefined\1/g, 'TRUE')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, '``')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/\bwindow\.VM[A-Za-z0-9_$]+\b/g, 'VM_GLOBAL')
    .replace(/\?\s*window\s*:\s*null\b/g, '? null : null');
}
const failures = [];

// Self-test: comments and strings must not trigger the network gate, but a
// real fetch() call must still be rejected.
(function selfTestPureCode() {
  const commented = pureCode("// fetch('/nope')\nconst note = 'sendBeacon(';");
  const executable = pureCode("fetch('/x');");
  const pattern = /\b(?:fetch|XMLHttpRequest|sendBeacon|WebSocket)\s*\(/g;
  if (pattern.test(commented) || !pattern.test(executable)) {
    failures.push('check-static self-test: pure-code network detector is broken');
  }
})();

const VERSION_QUERY = /[?&]v=(\d+)/g;

function versionQueries(src) {
  return src.match(VERSION_QUERY) || [];
}

function staleVersionQueries(src) {
  return versionQueries(src).filter((query) => (
    Number(query.split('=')[1]) !== EXPECTED_VERSION
  ));
}

// Self-test: prove the shared detector actually catches a stale version before
// we trust it to guard HTML and sw.js. Runs in-memory, never touches a file.
(function selfTestVersionGate() {
  const probe = `./probe.js?v=${EXPECTED_VERSION}&other.js?v=${EXPECTED_VERSION + 1}`;
  const found = staleVersionQueries(probe);
  if (found.length !== 1 || !found[0].endsWith(`v=${EXPECTED_VERSION + 1}`)) {
    failures.push('check-static self-test: stale ?v= detector is broken');
  }
})();

// Every documented purity exception must point at a registered pure module and
// only allow tokens the checker knows how to detect.
(function selfTestPureExceptions() {
  for (const [file, tokens] of Object.entries(PURE_TOKEN_EXCEPTIONS)) {
    if (!PURE_MODULES.includes(file)) {
      failures.push(`check-static self-test: purity exception for unregistered module ${file}`);
    }
    for (const token of tokens) {
      if (!PURE_EXTRA_TOKENS.includes(token)) {
        failures.push(`check-static self-test: unknown purity token ${token} for ${file}`);
      }
    }
  }
})();

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const all = walk(ROOT);
const jsFiles = all.filter((f) => f.endsWith('.js'));
const htmlFiles = all.filter((f) => f.endsWith('.html'));

for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (e) {
    failures.push(`${path.relative(ROOT, file)}: ${String(e.stderr || e.message).trim()}`);
  }
  const src = fs.readFileSync(file, 'utf8');
  if (/\beval\s*\(/.test(src)) failures.push(`${path.relative(ROOT, file)}: eval() is not allowed`);
  if (/document\.write\s*\(/.test(src)) failures.push(`${path.relative(ROOT, file)}: document.write() is not allowed`);
}

for (const file of PURE_MODULES) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  // Check executable code only: a comment or string that mentions fetch()
  // must not fail an otherwise pure module.
  const forbidden = pureCode(src).match(/\b(?:fetch|XMLHttpRequest|sendBeacon|WebSocket)\s*\(|\b(?:localStorage|sessionStorage)\b/g) || [];
  if (forbidden.length) failures.push(`${file}: pure modules must not use network or browser storage (${forbidden.join(', ')})`);
  const allowed = PURE_TOKEN_EXCEPTIONS[file] || [];
  const code = pureCode(src);
  const extra = PURE_EXTRA_TOKENS.filter((token) => (
    allowed.indexOf(token) === -1 && new RegExp('\\b' + token + '\\b').test(code)
  ));
  if (extra.length) {
    failures.push(`${file}: pure modules must not use DOM, timers, the clock or browser databases (${extra.join(', ')})`);
  }
}

for (const file of htmlFiles) {
  const html = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);
  if (!/http-equiv=["']Content-Security-Policy["']/i.test(html)) {
    failures.push(`${rel}: missing Content-Security-Policy meta tag`);
  }
  const rootAbsolute = html.match(/(?:href|src)="\/[^"]*"/gi) || [];
  if (rootAbsolute.length) failures.push(`${rel}: root-absolute links: ${rootAbsolute.join(', ')}`);
  const inline = html.match(/<script\b(?![^>]*\bsrc\s*=)[^>]*>/gi) || [];
  if (inline.length) failures.push(`${rel}: inline script tags: ${inline.join(', ')}`);
  for (const query of versionQueries(html)) {
    const version = Number(query.split('=')[1]);
    if (version !== EXPECTED_VERSION) failures.push(`${rel}: stale cache version ${query} (expected v${EXPECTED_VERSION})`);
  }
}

// v66 Overview cards navigate by section id. Keep the authored screen map and
// the screen buttons in sync with the dashboard markup. This checks source
// ids only; runtime data-screen attributes are added by dashboard-screens.js.
const dashboardScreensSrc = fs.readFileSync(path.join(ROOT, 'assets/js/dashboard-screens.js'), 'utf8');
const dashboardHtml = fs.readFileSync(path.join(ROOT, 'dashboard/index.html'), 'utf8');
const screenMap = /SCREEN_BY_ID\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\s*\)/.exec(dashboardScreensSrc);
if (!screenMap) {
  failures.push('dashboard-screens.js: cannot parse SCREEN_BY_ID');
} else {
  const mappedIds = Array.from(
    screenMap[1].matchAll(/^\s*([A-Za-z][A-Za-z0-9_-]*)\s*:/gm), (match) => match[1]);
  const authoredIds = new Set(Array.from(
    dashboardHtml.matchAll(/\bid="([^"]+)"/g), (match) => match[1]));
  for (const id of mappedIds) {
    if (!authoredIds.has(id)) {
      failures.push(`dashboard/index.html: missing id "${id}" mapped by SCREEN_BY_ID`);
    }
  }
}
const allowedScreens = new Set(['overview', 'money', 'records', 'planning', 'vault', 'all']);
const screenButtons = dashboardHtml.match(/<button\b[^>]*\bdata-screen="[^"]*"[^>]*>/gi) || [];
for (const button of screenButtons) {
  const match = /\bdata-screen="([^"]*)"/.exec(button);
  if (!match || !allowedScreens.has(match[1])) {
    failures.push(`dashboard/index.html: invalid screen button ${match ? match[0] : button}`);
  }
}

// Account calculators are generated from the public ones. Compare their
// element ids and calculator script so a future edit cannot silently drift.
const ACCOUNT_TOOLS = [
  'fire-number', 'home-loan', 'income-tax', 'other-loan', 'ppf', 'sip-goal'
];
function htmlIds(file) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  return (src.match(/\bid="[^"]+"/g) || []).sort().join(',');
}
for (const tool of ACCOUNT_TOOLS) {
  const publicFile = `calculators/${tool}/index.html`;
  const accountFile = `dashboard/tools/${tool}/index.html`;
  const publicHtml = fs.readFileSync(path.join(ROOT, publicFile), 'utf8');
  const account = fs.readFileSync(path.join(ROOT, accountFile), 'utf8');
  if (!account.includes('data-requires-auth="true"')) {
    failures.push(`${accountFile}: missing auth gate`);
  }
  if (!account.includes(`data-account-tool="${tool}"`)) {
    failures.push(`${accountFile}: missing account tool marker`);
  }
  if (!/name="robots" content="noindex"/.test(account)) {
    failures.push(`${accountFile}: account page must be noindex`);
  }
  if (!account.includes('assets/js/account-tools.js')) {
    failures.push(`${accountFile}: missing account tools bridge`);
  }
  if (htmlIds(publicFile) !== htmlIds(accountFile)) {
    failures.push(`${accountFile}: element ids drifted from ${publicFile}`);
  }
  const appScript = /calculators\/[^"']+\/app\.js/.exec(publicHtml);
  if (!appScript) {
    failures.push(`${publicFile}: calculator app script is missing`);
  } else {
    if (!account.includes(appScript[0])) {
      failures.push(`${accountFile}: calculator app script drifted from ${publicFile}`);
    } else if (account.indexOf('assets/js/account-tools.js') < account.indexOf(appScript[0])) {
      // Loaded before the calculator app, prefill clicks fire before any
      // calculator-runs handler exists and silently do nothing.
      failures.push(`${accountFile}: account-tools.js must load after the calculator app script`);
    }

    // Save wiring depends on load order: app.js defines AppReady,
    // calculator-runs.js exposes VMCalcShare, and the calculator app attaches
    // its handlers at load time. A later bridge silently disables Save.
    for (const [file, html] of [[publicFile, publicHtml], [accountFile, account]]) {
      if (!html.includes('id="planStatus"')) {
        failures.push(`${file}: missing #planStatus for save feedback`);
      }
      if (!html.includes('id="error" role="alert" aria-live="polite"')) {
        failures.push(`${file}: validation errors must be announced to assistive technology`);
      }
      const sharedApp = html.indexOf('assets/js/app.js');
      const runsBridge = html.indexOf('assets/js/calculator-runs.js');
      const calculatorApp = html.indexOf(appScript[0]);
      if (sharedApp < 0 || runsBridge < 0 || calculatorApp < 0 ||
          !(sharedApp < runsBridge && runsBridge < calculatorApp)) {
        failures.push(`${file}: load order must be app.js → calculator-runs.js → ${appScript[0]}`);
      }
    }
    const appJs = fs.readFileSync(path.join(ROOT, appScript[0]), 'utf8');
    if (!appJs.includes('VMCalcShare.attachSave')) {
      failures.push(`${appScript[0]}: calculator must attach Save through VMCalcShare`);
    }
    if (/\bpersistRun\s*\(/.test(appJs)) {
      failures.push(`${appScript[0]}: stale persistRun() would bypass explicit Save`);
    }
  }
}

// Theme application must not animate from the default dark tokens to a saved
// light theme. theme.js marks readiness only after load; base.css suppresses
// transitions until that marker exists.
const themeJs = fs.readFileSync(path.join(ROOT, 'assets/js/theme.js'), 'utf8');
const baseCss = fs.readFileSync(path.join(ROOT, 'assets/css/base.css'), 'utf8');
if (!themeJs.includes("data-theme-ready") || !themeJs.includes("addEventListener('load'")) {
  failures.push('theme.js: saved theme must be marked ready after load');
}
if (!baseCss.includes('html:not([data-theme-ready]) body')) {
  failures.push('base.css: initial theme transitions must be suppressed');
}

// The repayment table scrolls; keyboard users need a reachable region.
for (const file of ['calculators/home-loan/index.html', 'dashboard/tools/home-loan/index.html']) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  if (!html.includes('class="schedule-wrap" role="region" aria-label="Month-wise repayment schedule" tabindex="0"')) {
    failures.push(`${file}: repayment schedule must be a focusable labelled region`);
  }
}

const loginJs = fs.readFileSync(path.join(ROOT, 'assets/js/login.js'), 'utf8');
if (!loginJs.includes('<h1>') || loginJs.includes('<h2>')) {
  failures.push('login.js: auth states must expose exactly one h1');
}

// Keyboard users can bypass the shared nav in one Tab. app.js injects the
// link; base.css keeps it off-screen until focused.
const appJs = fs.readFileSync(path.join(ROOT, 'assets/js/app.js'), 'utf8');
if (!appJs.includes('Skip to main content') || !appJs.includes("document.querySelector('header.hero')")) {
  failures.push('app.js: skip link must target <main> or the homepage hero');
}
if (!baseCss.includes('.skip-link:focus{ top:12px;')) {
  failures.push('base.css: skip link must appear on focus');
}

const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
if (!sw.includes(`vittimoney-v${EXPECTED_VERSION}`)) {
  failures.push(`sw.js: expected CACHE_NAME vittimoney-v${EXPECTED_VERSION}`);
}
// Service-worker precache URLs are versioned too. A stale ?v= there silently
// serves old assets even when every HTML page is current, so gate it here as
// well. vendor files are intentionally unversioned and are skipped by the
// regex, which only reports versions that are present but wrong.
if (!versionQueries(sw).length) {
  failures.push('sw.js: no versioned precache URLs found');
}
for (const query of versionQueries(sw)) {
  const version = Number(query.split('=')[1]);
  if (version !== EXPECTED_VERSION) failures.push(`sw.js: stale cache version ${query} (expected v${EXPECTED_VERSION})`);
}

try {
  execFileSync('git', ['diff', '--check'], { cwd: ROOT, stdio: 'pipe' });
} catch (e) {
  failures.push(`git diff --check: ${String(e.stdout || e.stderr || e.message).trim()}`);
}

if (failures.length) {
  console.error('Static checks FAILED:\n- ' + failures.join('\n- '));
  process.exit(1);
}

console.log(`Static checks OK: ${jsFiles.length} JS files parsed, ${htmlFiles.length} HTML files checked, git diff --check clean.`);
