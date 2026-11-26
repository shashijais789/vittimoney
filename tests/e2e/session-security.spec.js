// Session hardening — idle expiry and cross-tab lock must clear the stored
// session key, while a brand-new tab still starts locked. The approved
// Shashi / 12345678 profile is created through the shared helper (including
// the mandatory recovery confirmation).

const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, createProfile, unlockProfile,
} = require('./helpers');

async function markSessionIdle(page) {
  await page.evaluate(() => {
    sessionStorage.setItem('vm_last_activity', String(Date.now() - Auth.IDLE_MS - 60 * 1000));
  });
}

async function sessionState(page) {
  return page.evaluate(() => ({
    hasSession: !!sessionStorage.getItem('vm_session'),
    loggedIn: Auth.isLoggedIn(),
  }));
}

test('an idle session is cleared and redirected to a safe return path', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  expect(await sessionState(page)).toEqual({ hasSession: true, loggedIn: true });

  await markSessionIdle(page);
  await page.reload();
  await page.waitForURL(/\/login\/index\.html\?redirect=/);

  const redirect = await page.evaluate(() => new URLSearchParams(location.search).get('redirect'));
  expect(redirect).toBe('/dashboard/index.html');
  expect(await sessionState(page)).toEqual({ hasSession: false, loggedIn: false });
  expect(errors).toEqual([]);
});

test('locking one tab invalidates the session in another tab', async ({ context, page }) => {
  const errorsA = attachDiagnostics(page);
  await createProfile(page);

  const second = await context.newPage();
  const errorsB = attachDiagnostics(second);
  await stubExternal(second);
  await second.goto('/login/index.html');
  await unlockProfile(second, { name: PROFILE.name });
  expect(await sessionState(second)).toEqual({ hasSession: true, loggedIn: true });

  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  expect(await sessionState(page)).toEqual({ hasSession: false, loggedIn: false });

  // Both re-check hooks must notice the bumped epoch; either one can run first.
  await second.bringToFront();
  await second.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await second.waitForURL(/\/login\/index\.html\?redirect=/);
  expect(await sessionState(second)).toEqual({ hasSession: false, loggedIn: false });

  await second.close();
  expect(errorsA).toEqual([]);
  expect(errorsB).toEqual([]);
});

test('activity refreshes the idle timer but a second tab still needs its own unlock', async ({ context, page }) => {
  const errorsA = attachDiagnostics(page);
  await createProfile(page);

  await markSessionIdle(page);
  // Real keyboard input, not a synthetic storage write, must refresh the timer.
  await page.keyboard.press('Shift');
  await page.waitForTimeout(250);

  expect(page.url()).toMatch(/\/dashboard\/index\.html/);
  const state = await page.evaluate(() => ({
    hasSession: !!sessionStorage.getItem('vm_session'),
    loggedIn: Auth.isLoggedIn(),
    lastActivity: Number(sessionStorage.getItem('vm_last_activity')),
    idleMs: Auth.IDLE_MS,
  }));
  expect(state.idleMs).toBe(30 * 60 * 1000);
  expect(state.hasSession).toBe(true);
  expect(state.loggedIn).toBe(true);
  expect(Date.now() - state.lastActivity).toBeLessThan(state.idleMs);

  const second = await context.newPage();
  const errorsB = attachDiagnostics(second);
  await stubExternal(second);
  await second.goto('/dashboard/index.html');
  await second.waitForURL(/\/login\/index\.html\?redirect=/);
  expect(await sessionState(second)).toEqual({ hasSession: false, loggedIn: false });

  await second.close();
  expect(errorsA).toEqual([]);
  expect(errorsB).toEqual([]);
});
