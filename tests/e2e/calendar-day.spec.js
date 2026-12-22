// v71 calendar-day boundary: records carrying ISO timestamps are interpreted
// by their local calendar day across insights, budgets, goals and reports.
// Every date below is derived in the browser from the current date; the tests
// install no fake clock and make no external request.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, stubExternal, confirmMessage, answerConfirm,
} = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.use({ bypassCSP: true });

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoExternalRequests(requests, page) {
  const origin = new URL(page.url()).origin;
  const external = requests.filter((url) => (
    !url.startsWith(origin) && !/^(about:|blob:|data:)/.test(url)
  ));
  expect(external, 'no off-origin requests').toEqual([]);
}

function watchDownloads(page) {
  const downloads = [];
  page.on('download', (download) => downloads.push(download));
  return downloads;
}

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async (tags) => window.axe.run(document, {
    runOnly: { type: 'tag', values: tags }
  }), AXE_TAGS);
  const summary = results.violations.map((violation) => (
    violation.id + ' (' + violation.impact + '): ' + violation.nodes.slice(0, 3).map((node) => (
      node.target.join(' ') + ' — ' + String(node.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

async function expectFitsMobile(page, label) {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  expect(widths.scrollWidth, label + ' scrollWidth ' + widths.scrollWidth + ' at 390px')
    .toBeLessThanOrEqual(widths.innerWidth + 1);
}

// Seeding runs inside the page so all date arithmetic uses the browser's
// local calendar without a hardcoded month that would go stale.
async function seedStampedSpend(page) {
  return page.evaluate(async () => {
    const pad = (part) => String(part).padStart(2, '0');
    const iso = (date) => (
      date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    );
    const today = new Date();
    const previous = new Date(today.getFullYear(), today.getMonth() - 1, 15);
    const account = await DataProvider.saveAccount({
      name: 'Calendar day bank', type: 'bank', balance: 0
    });
    await Promise.all([
      DataProvider.saveTransaction({
        accountId: account.id, date: iso(today) + 'T09:30:00', type: 'expense',
        amount: 1500, category: 'food', note: 'Stamped current food'
      }),
      DataProvider.saveTransaction({
        accountId: account.id, date: iso(previous), type: 'expense',
        amount: 1500, category: 'food', note: 'Strict previous food'
      })
    ]);
    await DataProvider.saveBudget({
      month: iso(today).slice(0, 7), limits: { food: 5000 }
    });
    return { month: iso(today).slice(0, 7), previousMonth: iso(previous).slice(0, 7) };
  });
}

test('A — stamped spend appears in current-month insights and budget actuals', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await createProfile(page);
  const seeded = await seedStampedSpend(page);

  await page.reload();
  // The dashboard refreshes these cards on the existing event as well as on
  // load; dispatch it once so both paths see the same decrypted records.
  await page.evaluate(() => document.dispatchEvent(new Event('vm:transactions-changed')));

  await expect(page.locator('#insightMonthLabel')).toBeVisible();
  await expect(page.locator('#insightTotal')).toContainText('1,500');
  await expect(page.locator('#insightTop')).toHaveText('Food & dining');
  const legend = page.locator('#insightLegend .legend-row').filter({ hasText: 'Food & dining' });
  await expect(legend.locator('.legend-amount')).toContainText('1,500');
  await expect(page.locator('#budgetTotalActual')).toContainText('1,500');
  await expect(page.locator('#budgetMonthLabel')).toBeVisible();
  const body = await page.locator('body').innerText();
  expect(body, 'no false numeric result').not.toContain('NaN');
  expect(seeded.month, 'current month must differ from previous month')
    .not.toBe(seeded.previousMonth);

  expect(errors, 'console/page errors').toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('B — a stamped goal target paces as a real future month', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await createProfile(page);
  const target = await page.evaluate(async () => {
    const pad = (part) => String(part).padStart(2, '0');
    const iso = (date) => (
      date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    );
    const today = new Date();
    const future = new Date(today.getFullYear(), today.getMonth() + 3, 15);
    const day = iso(future);
    await DataProvider.saveGoal({
      kind: 'target', name: 'Stamped trip', targetAmount: 120000,
      saved: 30000, monthlyContribution: 5000, targetDate: day + 'T00:00:00'
    });
    return {
      day,
      label: future.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
    };
  });

  await page.reload();
  const row = page.locator('#goalList .goal-row').filter({ hasText: 'Stamped trip' });
  await expect(row).toHaveCount(1);
  const sub = await row.locator('.goal-sub').innerText();
  expect(sub, 'no formatted month from the stamped target').toContain('Target ' + target.label);
  expect(sub).not.toContain('No date');
  expect(sub).not.toContain('Target date passed');

  const refreshed = page.evaluate(() => new Promise((resolve) =>
    document.addEventListener('vm:pace-refreshed', resolve, { once: true })));
  await page.click('#paceRunBtn');
  await refreshed;
  const card = page.locator('[data-pace-goal]').filter({ hasText: 'Stamped trip' });
  await expect(card).toHaveCount(1);
  const monthsText = await card
    .locator('.pace-metric[data-pace-metric="months"] .pace-metric-value').innerText();
  expect(Number(monthsText.trim()), 'stamped future goal must have months').toBeGreaterThan(0);
  // The card shows the canonical day in readable form (e.g. 15 Mar 2027).
  const prettyTarget = await page.evaluate((d) => new Date(d + 'T00:00:00')
    .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }), target.day);
  await expect(card.locator('.pace-card-note').first())
    .toContainText('Target date: ' + prettyTarget);
  expect(await page.locator('body').innerText()).not.toContain('NaN');

  expect(errors, 'console/page errors').toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('C — a stamped report row exports its canonical CSV date', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await createProfile(page);
  const day = await page.evaluate(async () => {
    const pad = (part) => String(part).padStart(2, '0');
    const today = new Date();
    const iso = (
      today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate())
    );
    const account = await DataProvider.saveAccount({
      name: 'Report bank', type: 'bank', balance: 10000
    });
    await DataProvider.saveTransaction({
      accountId: account.id, date: iso + 'T09:30:00', type: 'expense',
      amount: 450, category: 'food', note: 'Stamped export row'
    });
    return iso;
  });

  await page.reload();
  await expect(page.locator('#reportStatus')).toContainText('1 matching transaction ');
  await expect(page.locator('[data-report-row]')).toHaveCount(1);
  // On screen the canonical day is readable; the CSV below keeps YYYY-MM-DD.
  const prettyDay = await page.evaluate((d) => new Date(d + 'T00:00:00')
    .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }), day);
  await expect(page.locator('[data-report-row]').first()).toContainText(prettyDay);

  const downloads = watchDownloads(page);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    (async () => {
      await page.click('#reportExportBtn');
      // v103: the plaintext CSV export asks inside the shared dialog first.
      expect(await confirmMessage(page)).toContain('plaintext');
      await answerConfirm(page);
    })()
  ]);
  const csv = fs.readFileSync(await download.path(), 'utf8').replace(/^\uFEFF/, '');
  const row = csv.split(/\r\n/).find((line) => line.includes('Stamped export row'));
  expect(row, 'stamped row must be present in the CSV').toBeTruthy();
  expect(row).toContain('"' + day + '"');
  expect(row).not.toContain('No date');
  expect(row).not.toContain('T09:30');

  expect(errors, 'console/page errors').toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('D — stamped data stays accessible and local-only at 390px', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await stubExternal(page);
  await createProfile(page);
  await page.evaluate(async () => {
    const pad = (part) => String(part).padStart(2, '0');
    const iso = (date) => (
      date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    );
    const today = new Date();
    const account = await DataProvider.saveAccount({
      name: 'Mobile bank', type: 'bank', balance: 0
    });
    for (const back of [2, 1, 0]) {
      const date = new Date(today.getFullYear(), today.getMonth() - back, 5);
      await DataProvider.saveTransaction({
        accountId: account.id, date: iso(date) + 'T09:30:00', type: 'expense',
        amount: 2000, category: 'food', note: 'Stamped food ' + back
      });
      await DataProvider.saveTransaction({
        accountId: account.id, date: iso(date) + 'T08:00:00', type: 'income',
        amount: 100000, category: 'salary', note: 'Stamped salary ' + back
      });
    }
    await DataProvider.saveBudget({
      month: iso(today).slice(0, 7), limits: { food: 5000 }
    });
  });

  await page.reload();
  await expect(page.locator('#insightTotal')).toContainText('2,000');
  await expect(page.locator('#budgetTotalActual')).toContainText('2,000');
  expect(await page.locator('body').innerText()).not.toContain('NaN');

  await audit(page, '390px stamped dashboard');
  await expectFitsMobile(page, '390px stamped dashboard');
  expect(errors, 'console/page errors').toEqual([]);
  expectNoExternalRequests(requests, page);
});
