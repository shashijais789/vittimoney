// Public pages: no auth required. Verifies branding, CSP, relative links,
// absence of inline scripts and a clean console on every release.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, stubExternal } = require('./helpers');

const PAGES = [
  '/index.html',
  '/404.html',
  '/disclaimer.html',
  '/privacy.html',
  '/terms.html',
  '/about/index.html',
  '/tools/index.html',
  '/calculators/index.html',
  '/calculators/fire-number/index.html',
  '/calculators/home-loan/index.html',
  '/calculators/income-tax/index.html',
  '/calculators/other-loan/index.html',
  '/calculators/ppf/index.html',
  '/calculators/sip-goal/index.html',
];

for (const url of PAGES) {
  test(`${url} renders cleanly`, async ({ page }) => {
    const errors = attachDiagnostics(page);
    await stubExternal(page);
    const response = await page.goto(url);
    expect(response.status(), `${url} HTTP status`).toBe(200);

    await expect(page).toHaveTitle(/VittiMoney/);
    await expect(page.locator('a.brand')).toContainText('VittiMoney');
    await expect(page.locator('a.brand')).toHaveAttribute('href', /^(?!\/)/);

    expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').count(), `${url} CSP`).toBe(1);
    expect(await page.locator('script:not([src])').count(), `${url} inline scripts`).toBe(0);
    expect(await page.locator('a[href^="/"], script[src^="/"], link[href^="/"]').count(), `${url} root-absolute links`).toBe(0);

    await expect(page.locator('.plan-nav')).toHaveCount(1);
    await expect(page.locator('.plan-nav .nav-dropdown-trigger')).toBeVisible();
    const planAfterTools = await page.evaluate(() => {
      const children = Array.from(document.querySelector('.nav-links').children);
      const tools = children.find((el) => el.tagName === 'A' && el.textContent.trim() === 'Tools');
      const plan = children.find((el) => el.classList.contains('plan-nav'));
      return Boolean(tools && plan && children.indexOf(plan) === children.indexOf(tools) + 1);
    });
    expect(planAfterTools, `${url} Plan nav placement`).toBe(true);

    expect(errors, `${url} console errors`).toEqual([]);
  });
}

test('protected dashboard redirects to login with a safe return path', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/dashboard/index.html');
  await page.waitForURL(/\/login\/index\.html\?redirect=/);
  expect(page.url()).toContain(encodeURIComponent('/dashboard/index.html'));
  await expect(page.locator('#unlockPass')).toBeVisible();
  expect(errors).toEqual([]);
});

test('external redirect parameter cannot leave the site', async ({ page }) => {
  await stubExternal(page);
  await page.goto('/login/index.html?redirect=https%3A%2F%2Fexample.com%2Fsteal');
  await page.click('#showCreate');
  await page.fill('#newName', 'Redirect Test');
  await page.fill('#newPass', '12345678');
  await page.fill('#newPass2', '12345678');
  await page.click('#createBtn');
  await page.fill('#onIncome', '100000');
  await page.fill('#onDob', '1990-01-01');
  await page.fill('#onExpenses', '40000');
  await page.click('#onboardingBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  expect(new URL(page.url()).origin).toBe(new URL('/', page.url()).origin);
});
