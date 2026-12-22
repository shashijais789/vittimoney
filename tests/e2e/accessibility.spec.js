// Automated accessibility gate. axe-core is injected from the local
// node_modules copy; CSP is bypassed only in this test context so the
// application itself keeps its strict production CSP.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const {
  createProfile, addAccount, stubExternal, answerConfirm, openNavMenu,
} = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BANK_CSV = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-02,Coffee shop,250,,99750',
].join('\n');

test.use({ bypassCSP: true });

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
  }));
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

test('login screen has a single page heading', async ({ page }) => {
  await stubExternal(page);
  await page.goto('/login/index.html');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toContainText('Welcome back');
});

test('login unlock and creation steps are accessible', async ({ page }) => {
  await stubExternal(page);
  await page.goto('/login/index.html');
  await expect(page.locator('#unlockPass')).toBeVisible();
  await expect(page.locator('#unlockModeToggle')).toHaveCount(0);
  await audit(page, 'login unlock');

  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  await audit(page, 'login create');
  await page.fill('#newName', 'A11y Profile');
  await page.fill('#newPass', '12345678');
  await page.fill('#newPass2', '12345678');
  await page.click('#createBtn');
  await expect(page.locator('#onboardingForm')).toBeVisible();
  await audit(page, 'onboarding step');
});

test('Settings appearance buttons expose the active theme', async ({ page }) => {
  await stubExternal(page);
  await page.goto('/login/index.html');
  await expect(page.locator('.nav-settings-btn')).toBeVisible();
  await page.evaluate(() => window.VMTheme.set('dark'));

  await page.click('.nav-settings-btn');
  await expect(page.locator('#vmSetDark')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#vmSetLight')).toHaveAttribute('aria-pressed', 'false');
  await page.click('#vmSetLight');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('#vmSetDark')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#vmSetLight')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#vmSettingsClose');
});

test('saved light theme applies before the first paint', async ({ page }) => {
  await stubExternal(page);
  await page.goto('/index.html');
  await page.evaluate(() => localStorage.setItem('vitti-theme', 'light'));
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      window.__themeAtDomReady = {
        background: getComputedStyle(document.body).backgroundColor,
        transition: getComputedStyle(document.body).transitionDuration,
      };
    });
  });
  await page.reload();
  expect(await page.evaluate(() => window.__themeAtDomReady)).toEqual({
    background: 'rgb(246, 246, 244)', transition: '0s',
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme-ready', '');
});

test.describe('accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await createProfile(page);
  });

  test('dashboard is accessible in light and dark themes', async ({ page }) => {
    await addAccount(page, { name: 'Accessible Account', balance: '100000' });
    await page.evaluate(() => window.VMTheme.set('light'));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.waitForTimeout(250); // let nav colour transitions settle before sampling contrast
    await audit(page, 'light dashboard');

    await page.evaluate(() => window.VMTheme.set('dark'));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.waitForTimeout(250);
    await audit(page, 'dark dashboard');
  });

  test('import flow is accessible on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await addAccount(page, { name: 'Mobile Access Account', balance: '100000' });
    await page.click('#importTxBtn');
    await page.setInputFiles('#statementFile', {
      name: 'mobile.csv', mimeType: 'text/csv', buffer: Buffer.from(BANK_CSV),
    });
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await audit(page, 'mobile import');
  });

  test('loan modal is accessible', async ({ page }) => {
    await page.click('#addLoanBtn');
    await expect(page.locator('#loanName')).toBeFocused();
    await audit(page, 'loan modal');
  });

  test('shared confirm, settings and the add chooser are accessible', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await addAccount(page, { name: 'Dialog Account', balance: '2500' });

    // The v103 destructive prompt: message, typed gate and its hint.
    await page.locator('[data-del-account]').first().click();
    await expect(page.locator('.vm-confirm')).toBeVisible();
    await audit(page, 'typed confirm dialog');
    await answerConfirm(page, { accept: false });

    // One Settings dialog with labelled Display and Profile groups.
    await openNavMenu(page, 'Profile');
    await page.click('#vmAcctSettings');
    await expect(page.locator('#vmSettingsModal')).toBeVisible();
    await audit(page, 'settings dialog');

    // The unsaved-change warning asks before discarding a draft.
    await page.fill('#vmSetName', 'Changed Name');
    await page.keyboard.press('Escape');
    await expect(page.locator('#vmSettingsDiscard')).toBeVisible();
    await audit(page, 'settings discard warning');
    await page.locator('#vmDiscardKeep').click();
    await page.keyboard.press('Escape');
    await page.locator('#vmDiscardConfirm').click();
    await expect(page.locator('#vmSettingsModal')).toBeHidden();

    // No type still offers every item instead of an "Unknown item" dead end,
    // and the chooser fits a phone without horizontal scrolling.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dashboard/add/index.html');
    await expect(page.locator('#addChooser')).toBeVisible();
    const widths = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(widths.scrollWidth, `add chooser scrollWidth ${widths.scrollWidth} at 390px`)
      .toBeLessThanOrEqual(widths.innerWidth + 1);
    await audit(page, 'mobile add type chooser');
  });

  test('modal traps Tab and Shift+Tab and makes the background inert', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await addAccount(page, { name: 'Trap Account', balance: '1000' });
    await page.click('#addAccountBtn');
    await expect(page.locator('.vm-modal-dialog')).toBeVisible();
    await expect(page.locator('#accName')).toBeFocused();

    const backgroundState = await page.evaluate(() => {
      const child = document.querySelector('#addAccountBtn').closest('body > *');
      return { inert: child && child.inert === true, tag: child && child.tagName };
    });
    expect(backgroundState.inert, `background ${backgroundState.tag} must be inert`).toBe(true);

    const selector = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    const count = await page.evaluate((sel) => {
      const dialog = document.querySelector('.vm-modal-dialog');
      const nodes = Array.from(dialog.querySelectorAll(sel))
        .filter((node) => node.offsetParent !== null || node === document.activeElement);
      nodes.forEach((node, i) => node.setAttribute('data-test-focus-index', String(i)));
      return nodes.length;
    }, selector);
    expect(count).toBeGreaterThan(1);

    async function focused() {
      return page.evaluate(() => {
        const el = document.activeElement;
        return {
          inDialog: Boolean(el.closest('.vm-modal-dialog')),
          index: el.getAttribute('data-test-focus-index'),
          id: el.id || el.tagName,
        };
      });
    }

    let current = await focused();
    expect(current.inDialog, 'initial focus must be inside the dialog').toBe(true);
    let currentIndex = Number(current.index);
    expect(Number.isInteger(currentIndex)).toBe(true);

    for (let step = 0; step < count + 2; step++) {
      await page.keyboard.press('Tab');
      const next = await focused();
      expect(next.inDialog, `Tab moved focus to ${next.id} at step ${step}`).toBe(true);
      const nextIndex = Number(next.index);
      expect(nextIndex, `Tab did not cycle at step ${step}`).toBe((currentIndex + 1) % count);
      currentIndex = nextIndex;
    }

    await page.evaluate(() => {
      document.querySelector('.vm-modal-dialog [data-test-focus-index="0"]').focus();
    });
    await page.keyboard.press('Shift+Tab');
    const back = await focused();
    expect(back.inDialog, 'Shift+Tab moved focus outside the dialog').toBe(true);
    expect(back.index, 'Shift+Tab must wrap from first to last').toBe(String(count - 1));

    await page.keyboard.press('Escape');
    await expect(page.locator('.vm-modal-dialog')).toBeHidden();
    const restored = await page.evaluate(() => {
      const child = document.querySelector('#addAccountBtn').closest('body > *');
      return child && child.inert === false;
    });
    expect(restored, 'background must be restored after close').toBe(true);
    expect(errors).toEqual([]);
  });

  test('dashboard has no horizontal overflow at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await addAccount(page, { name: 'Responsive Account', balance: '100000' });
    const widths = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(widths.scrollWidth, `document scrollWidth ${widths.scrollWidth} at 390px`).toBeLessThanOrEqual(widths.innerWidth + 1);
  });

  test('encrypted export download keeps its blob URL alive through the download', async ({ page }) => {
    await addAccount(page, { name: 'Export Account', balance: '1000' });
    await page.evaluate(() => {
      window.__vmRevokes = [];
      const revoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = function (url) {
        window.__vmRevokes.push(url);
        return revoke(url);
      };
    });

    // The single Export data button now downloads an encrypted backup directly.
    const downloadPromise = page.waitForEvent('download');
    await page.click('#exportBtn');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^vittimoney-backup-\d{4}-\d{2}-\d{2}\.json$/);

    // A synchronous revoke lands before the download event; the deferral must
    // not fire during this test (the production delay is 60 seconds).
    expect(await page.evaluate(() => window.__vmRevokes.length), 'object URL revoked too early').toBe(0);

    const text = fs.readFileSync(await download.path(), 'utf8');
    const data = JSON.parse(text);
    expect(data.format).toBe('vittimoney-encrypted-backup');
    expect(data.version).toBe(1);
    expect(text, 'profile name must stay encrypted').not.toContain('Shashi');
    expect(text, 'account name must stay encrypted').not.toContain('Export Account');
  });

  test('account workspace pages are accessible and fit a 390px screen', async ({ page }) => {
    // beforeEach has already created the profile and signed in. Disable
    // transitions so axe never samples a half-applied theme (base.css honours
    // prefers-reduced-motion with near-zero transition durations).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    async function fits(label) {
      const widths = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(widths.scrollWidth, `${label} scrollWidth ${widths.scrollWidth} at 390px`)
        .toBeLessThanOrEqual(widths.innerWidth + 1);
    }

    await page.goto('/dashboard/planner/index.html');
    await expect(page.getByRole('heading', { level: 1, name: 'Calculators' })).toBeVisible();
    await audit(page, 'mobile Calculators');
    await fits('Calculators');

    await page.evaluate(() => window.VMTheme.set('light'));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.waitForTimeout(250);
    await audit(page, 'light Calculators');

    await page.goto('/dashboard/tools/fire-number/index.html');
    await expect(page.locator('#accountBanner')).toBeVisible();
    await audit(page, 'mobile account calculator');

    await page.goto('/dashboard/add/index.html?type=ppf');
    await expect(page.locator('#addTitle')).toHaveText('Add PPF');
    await audit(page, 'mobile focused add page');
    await fits('focused add page');
  });

  test('calculator validation errors are announced', async ({ page }) => {
    await page.goto('/calculators/ppf/index.html');
    await page.fill('#contribution', '10');
    await page.click('#calculate');
    const error = page.locator('#error');
    await expect(error).toHaveText('The minimum PPF deposit is ₹500 per financial year.');
    await expect(error).toHaveAttribute('role', 'alert');
    await expect(error).toHaveAttribute('aria-live', 'polite');
    await audit(page, 'invalid calculator');
  });

  test('home-loan schedule is keyboard reachable and accessible in both themes', async ({ page }) => {
    await page.goto('/calculators/home-loan/index.html');
    // Start dates are user-supplied in v73; enter one explicitly so Calculate
    // actually renders the schedule and its paid-EMI summary for the audits.
    await page.fill('#amount', '4000000');
    await page.fill('#rate', '8.5');
    await page.fill('#years', '20');
    await page.fill('#startDate', '2024-04-05');
    await page.click('#calculate');
    await expect(page.locator('.summary-new')).toBeVisible();
    // v73 removed the auto-restored result, so the results panel now fades in
    // on this click. Sample contrast only after the opacity transition settles.
    await expect(page.locator('#results')).toHaveCSS('opacity', '1');
    const schedule = page.locator('.schedule-wrap');
    await expect(schedule).toHaveAttribute('role', 'region');
    await expect(schedule).toHaveAttribute('aria-label', 'Month-wise repayment schedule');
    await expect(schedule).toHaveAttribute('tabindex', '0');
    await schedule.focus();
    await expect(schedule).toBeFocused();
    await page.evaluate(() => window.VMTheme.set('dark'));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.waitForTimeout(250); // let theme colour transitions settle
    await audit(page, 'home-loan results in dark theme');

    await page.evaluate(() => window.VMTheme.set('light'));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.waitForTimeout(250);
    await audit(page, 'home-loan results in light theme');
  });
});
