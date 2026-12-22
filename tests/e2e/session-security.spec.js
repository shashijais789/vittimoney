// Session hardening — idle expiry and cross-tab lock must clear the stored
// session key, while a brand-new tab still starts locked. The approved
// Shashi / 12345678 profile is created through the shared helper, which now
// goes straight from the create form to onboarding.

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

// v69 restored-page hardening. These fixtures use only DataProvider writes and
// explicit storage setup; synthetic PageTransitionEvents stand in for a real
// bfcache restore without installing a fake clock or waiting on a timer.

const LOCK_HISTORY_SECRET = 'SECRET-account-lock-history-4401';
const RESTORE_SECRET = 'SECRET-account-restore-5502';
const EPOCH_SECRET = 'SECRET-account-epoch-6603';
const VALID_RESTORE_SECRET = 'SECRET-account-valid-restore-7704';

async function seedSecretAccount(page, name) {
  await page.evaluate(async (accountName) => {
    await DataProvider.saveAccount({ name: accountName, type: 'bank', balance: '100000' });
  }, name);
  // Direct DataProvider seeding does not emit the dashboard's change events.
  await page.reload();
  await expect(page.locator('#accountsList')).toContainText(name);
}

async function dispatchPersistedTransition(page, type) {
  await page.evaluate((eventType) => {
    let event = null;
    if (typeof PageTransitionEvent === 'function') {
      try {
        event = new PageTransitionEvent(eventType, { persisted: true });
      } catch (e) {
        event = null;
      }
    }
    if (!event || event.persisted !== true) {
      event = new Event(eventType);
      Object.defineProperty(event, 'persisted', { value: true, configurable: true });
    }
    window.dispatchEvent(event);
  }, type);
}

test('locking replaces the authenticated dashboard in history', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedSecretAccount(page, LOCK_HISTORY_SECRET);

  const navigations = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations.push(frame.url());
  });

  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  expect(await sessionState(page)).toEqual({ hasSession: false, loggedIn: false });

  await page.goBack();
  await expect(page).not.toHaveURL(/\/dashboard\/index\.html/);
  expect(navigations.filter((url) => /\/dashboard\/index\.html/.test(url))).toEqual([]);
  await expect(page.locator('body')).not.toContainText(LOCK_HISTORY_SECRET);
  expect(await page.evaluate(() => sessionStorage.getItem('vm_session'))).toBeNull();
  expect(errors).toEqual([]);
});

test('a persisted restore with no session blanks and redirects', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedSecretAccount(page, RESTORE_SECRET);

  const before = await page.evaluate(() => {
    sessionStorage.removeItem('vm_session');
    return {
      hasSession: Boolean(sessionStorage.getItem('vm_session')),
      loggedIn: Auth.isLoggedIn(),
      hasEpoch: sessionStorage.getItem('vm_session_epoch') !== null
    };
  });
  expect(before).toEqual({ hasSession: false, loggedIn: true, hasEpoch: true });

  await dispatchPersistedTransition(page, 'pagehide');
  await expect(page.locator('body')).toHaveClass(/vm-auth-blanked/);
  await dispatchPersistedTransition(page, 'pageshow');
  await page.waitForURL(/\/login\/index\.html\?redirect=/);
  await expect(page.locator('body')).not.toContainText(RESTORE_SECRET);
  expect(await page.evaluate(() => sessionStorage.getItem('vm_session'))).toBeNull();
  expect(errors).toEqual([]);
});

test('a persisted restore after another tab locks fails closed', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedSecretAccount(page, EPOCH_SECRET);

  const epochs = await page.evaluate(() => {
    const previous = localStorage.getItem('vm_lock_epoch');
    const current = Number(previous);
    const next = Number.isSafeInteger(current)
      ? Math.max(Date.now(), current + 1)
      : Date.now();
    localStorage.setItem('vm_lock_epoch', String(next));
    return {
      previous: previous,
      next: String(next),
      sessionEpoch: sessionStorage.getItem('vm_session_epoch')
    };
  });
  expect(epochs.next).not.toBe(epochs.previous);
  expect(epochs.sessionEpoch).toBe(epochs.previous);

  await dispatchPersistedTransition(page, 'pagehide');
  await expect(page.locator('body')).toHaveClass(/vm-auth-blanked/);
  await dispatchPersistedTransition(page, 'pageshow');
  await page.waitForURL(/\/login\/index\.html\?redirect=/);
  await expect(page.locator('body')).not.toContainText(EPOCH_SECRET);
  expect(await page.evaluate(() => Boolean(sessionStorage.getItem('vm_session')))).toBe(false);
  expect(errors).toEqual([]);
});

test('a valid persisted restore stays on the dashboard', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedSecretAccount(page, VALID_RESTORE_SECRET);

  const facts = await page.evaluate(() => {
    const epoch = localStorage.getItem('vm_lock_epoch');
    if (!epoch) throw new Error('missing lock epoch fixture');
    sessionStorage.setItem('vm_session_epoch', epoch);
    sessionStorage.setItem('vm_last_activity', String(Date.now()));
    return {
      hasSession: Boolean(sessionStorage.getItem('vm_session')),
      loggedIn: Auth.isLoggedIn(),
      epochsMatch: sessionStorage.getItem('vm_session_epoch') === epoch
    };
  });
  expect(facts).toEqual({ hasSession: true, loggedIn: true, epochsMatch: true });

  await dispatchPersistedTransition(page, 'pagehide');
  await expect(page.locator('body')).toHaveClass(/vm-auth-blanked/);
  await dispatchPersistedTransition(page, 'pageshow');
  await expect(page).toHaveURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#accountsList')).toContainText(VALID_RESTORE_SECRET);
  await expect(page.locator('body')).not.toHaveClass(/vm-auth-blanked/);
  expect(errors).toEqual([]);
});
