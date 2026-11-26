// v67 account-only dashboard navigation: #dashScreens and #dashRail now live
// in an overlay on the global top nav. It exists only for a signed-in user on
// the dashboard, starts closed, and is a complete keyboard/AT disclosure. IDs,
// hashes and deep links are unchanged, and no data or network behaviour changes.

const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, createProfile, openAccountNav,
} = require('./helpers');

const AXE_SOURCE = require('fs').readFileSync(require('path').join(__dirname, '../../node_modules/axe-core/axe.min.js'), 'utf8');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Mirrors the public page list in public-pages.spec.js: none of these may ship
// the account-only trigger or menu for an anonymous visitor.
const PUBLIC_PAGES = [
  '/index.html',
  '/404.html',
  '/disclaimer.html',
  '/privacy.html',
  '/terms.html',
  '/about/index.html',
  '/tools/index.html',
  '/calculators/fire-number/index.html',
  '/calculators/home-loan/index.html',
  '/calculators/income-tax/index.html',
  '/calculators/other-loan/index.html',
  '/calculators/ppf/index.html',
  '/calculators/sip-goal/index.html',
];

test.use({ bypassCSP: true });

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async (tags) => window.axe.run(document, {
    runOnly: { type: 'tag', values: tags },
  }), AXE_TAGS);
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

async function expectFitsMobile(page, label) {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(widths.scrollWidth, `${label} scrollWidth ${widths.scrollWidth} at 390px`)
    .toBeLessThanOrEqual(widths.innerWidth + 1);
}

// Count only descendants that are actually rendered and focusable. A closed
// overlay must expose zero links/buttons to sighted keyboard users and AT.
async function visibleFocusableCount(page) {
  return page.evaluate(() => {
    const menu = document.getElementById('accountNavMenu');
    if (!menu) return -1;
    const hiddenInTree = (el) => {
      for (let node = el; node; node = node.parentElement) {
        if (node.hasAttribute('hidden') || node.hasAttribute('inert')) return true;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return true;
      }
      return false;
    };
    return Array.from(menu.querySelectorAll('a,button')).filter((el) => (
      !el.hasAttribute('disabled') && !hiddenInTree(el) && el.getClientRects().length > 0
    )).length;
  });
}

test('account-only dashboard navigation is scoped to the logged-in dashboard', async ({ page }) => {
  const errors = attachDiagnostics(page);
  for (const url of PUBLIC_PAGES) {
    await page.goto(url);
    expect(await page.locator('.account-nav-trigger').count(), `${url} trigger count`).toBe(0);
    expect(await page.locator('#accountNavMenu').count(), `${url} menu count`).toBe(0);
  }

  await page.goto('/dashboard/index.html');
  await page.waitForURL(/\/login\/index\.html/);
  expect(await page.locator('.account-nav-trigger').count(), 'locked trigger count').toBe(0);
  expect(await page.locator('#accountNavMenu').count(), 'locked menu count').toBe(0);

  await createProfile(page);
  await expect(page.locator('.account-nav-trigger')).toHaveCount(1);
  await expect(page.locator('.account-nav-trigger')).toBeVisible();
  await expect(page.locator('#accountNavMenu')).toHaveCount(1);

  const scoped = await page.evaluate(() => {
    const menu = document.getElementById('accountNavMenu');
    return {
      screensInMenu: Boolean(menu && menu.querySelector('#dashScreens')),
      railInMenu: Boolean(menu && menu.querySelector('#dashRail')),
      screensInMain: document.querySelectorAll('main #dashScreens').length,
      railInMain: document.querySelectorAll('main #dashRail').length,
    };
  });
  expect(scoped.screensInMenu, '#dashScreens inside #accountNavMenu').toBe(true);
  expect(scoped.railInMenu, '#dashRail inside #accountNavMenu').toBe(true);
  expect(scoped.screensInMain, 'main #dashScreens count').toBe(0);
  expect(scoped.railInMain, 'main #dashRail count').toBe(0);
  expect(errors).toEqual([]);
});

test('the overlay is a complete disclosure', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const trigger = page.locator('.account-nav-trigger');
  const menu = page.locator('#accountNavMenu');

  await expect(trigger).toHaveAttribute('aria-controls', 'accountNavMenu');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeHidden();
  expect(await visibleFocusableCount(page), 'hidden overlay links/buttons').toBe(0);

  await openAccountNav(page);
  expect(await visibleFocusableCount(page), 'open overlay links/buttons').toBeGreaterThan(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toHaveAccessibleName(new RegExp(PROFILE.name));
  await expect(trigger).toHaveAccessibleName(/dashboard navigation/i);

  const close = menu.getByRole('button', { name: 'Close dashboard navigation' });
  await expect(close).toBeVisible();
  await close.click();
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();

  await openAccountNav(page);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();

  await openAccountNav(page);
  await page.mouse.click(10, 200);
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  // The account overlay and the Plan dropdown are mutually exclusive.
  await openAccountNav(page);
  await page.click('.plan-nav .nav-dropdown-trigger');
  await expect(menu).toBeHidden();
  await expect(page.locator('#planMenu')).toBeVisible();

  await trigger.click();
  await expect(page.locator('#planMenu')).toBeHidden();
  await expect(menu).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  expect(errors).toEqual([]);
});

test('the overlay is accessible and fits at 390px', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  const origin = new URL(page.url()).origin;
  const offOrigin = () => requests.filter((url) => !url.startsWith(origin));

  await audit(page, 'closed account navigation');
  await expectFitsMobile(page, 'closed account navigation');

  await openAccountNav(page);
  await audit(page, 'open account navigation');
  await expectFitsMobile(page, 'open account navigation');

  expect(offOrigin(), 'off-origin requests').toEqual([]);
  expect(errors, 'console and page errors').toEqual([]);
});
