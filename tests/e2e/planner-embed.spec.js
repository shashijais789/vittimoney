// W10 — Planner workflow. The embedded calculator sizes the frame to its
// content, saving a run offers a record hand-off that writes nothing on its
// own, and the Planner (only) prefills from the money snapshot.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test.use({ serviceWorkers: 'block' });

function frameMetrics(page) {
  return page.evaluate(() => {
    const frame = document.getElementById('plannerFrame');
    const doc = frame ? frame.contentDocument : null;
    if (!doc || !doc.documentElement) {
      return { clientHeight: 0, contentHeight: 0, innerHeight: 0 };
    }
    return {
      clientHeight: frame.clientHeight,
      contentHeight: Math.max(
        doc.body ? doc.body.scrollHeight : 0,
        doc.documentElement.scrollHeight || 0
      ),
      innerHeight: doc.documentElement.clientHeight || 0
    };
  });
}

test('the embedded calculator sizes the frame to its content', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/planner/index.html');
  await expect(page.locator('#plannerFrame')).toBeVisible();

  // The content message lands after the calculator renders, so poll until the
  // frame and its document agree instead of reading one fixed height.
  await expect.poll(async () => {
    const m = await frameMetrics(page);
    return Math.abs(m.clientHeight - m.contentHeight) <= 4 && m.clientHeight > 600;
  }).toBe(true);

  let metrics = await frameMetrics(page);
  // The frame tracks the content instead of the old fixed 760px box, and it
  // has grown past the placeholder minimum.
  expect(metrics.clientHeight).toBeGreaterThan(420);
  // And there is no second scrollbar inside the frame.
  expect(metrics.contentHeight).toBeLessThanOrEqual(metrics.innerHeight + 2);

  // Switching calculators re-measures the new content.
  await page.click('#plannerTab-ppf');
  await expect(page.locator('#plannerFrame'))
    .toHaveAttribute('src', /ppf\/index\.html\?embed=1/);
  await expect.poll(async () => {
    const m = await frameMetrics(page);
    return Math.abs(m.clientHeight - m.contentHeight) <= 4 && m.clientHeight >= 320;
  }).toBe(true);
  metrics = await frameMetrics(page);
  expect(metrics.contentHeight).toBeLessThanOrEqual(metrics.innerHeight + 2);

  expect(errors).toEqual([]);
});

test('a saved run offers a record hand-off and writes nothing by itself', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/planner/index.html');

  const frame = page.frameLocator('#plannerFrame');
  await frame.locator('#amount').fill('4000000');
  await frame.locator('#rate').fill('8.5');
  await frame.locator('#years').fill('20');
  await frame.locator('#startDate').fill('2024-04-05');
  await frame.locator('#saveBtn').click();
  await expect(frame.locator('#planStatus')).toContainText('Saved to your dashboard');

  const handoff = page.locator('#plannerHandoff');
  await expect(handoff).toBeVisible();
  await expect(handoff).toContainText('Nothing is written until you save');
  const link = page.locator('#plannerHandoffLink');
  await expect(link).toBeVisible();
  await expect(link).toHaveText('Create a home loan from this run');
  await expect(link).toHaveAttribute(
    'href', /(?:^|\/)add\/index\.html\?type=home-loan&run=[^&]+$/
  );

  // Nothing was written to the loans store by saving the run.
  const loansBefore = await page.evaluate(async () => (await DataProvider.listLoans()).length);
  expect(loansBefore).toBe(0);

  // Dismissing hides it; the next save offers it again.
  await page.click('#plannerHandoffDismiss');
  await expect(handoff).toBeHidden();
  await frame.locator('#saveBtn').click();
  await expect(handoff).toBeVisible();

  await link.click();
  await expect(page).toHaveURL(/\/dashboard\/add\/index\.html\?type=home-loan&run=/);
  await expect(page.locator('#addPrincipal')).toHaveValue('4000000');
  await expect(page.locator('#addRate')).toHaveValue('8.5');
  await expect(page.locator('#addMonths')).toHaveValue('240');
  await expect(page.locator('#addStart')).toHaveValue('2024-04-05');
  await expect(page.locator('#addSub')).toContainText('Prefilled from your saved calculator run');
  const loansAfterPrefill = await page.evaluate(async () => (await DataProvider.listLoans()).length);
  expect(loansAfterPrefill).toBe(0);

  await page.click('#saveBtn');
  await expect(page).toHaveURL(/\/dashboard\/index\.html#loansSection/);
  const saved = await page.evaluate(async () => (await DataProvider.listLoans()).length);
  expect(saved).toBe(1);
  expect(errors).toEqual([]);
});

test('a SIP run prefills the goal form without writing a goal', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/planner/index.html');

  await page.click('#plannerTab-sip-goal');
  const frame = page.frameLocator('#plannerFrame');
  await expect(frame.locator('#saveBtn')).toBeVisible();
  await frame.locator('#saveBtn').click();
  await expect(frame.locator('#planStatus')).toContainText('Saved to your dashboard');

  const run = await page.evaluate(async () => {
    const runs = await DataProvider.listRuns();
    return runs.find((item) => item.tool === 'sip-goal') || null;
  });
  expect(run).not.toBeNull();

  const goalButton = page.locator('#plannerHandoffGoal');
  await expect(goalButton).toBeVisible();
  await expect(goalButton).toHaveText('Add a savings goal from this run');

  const goalsBefore = await page.evaluate(async () => (await DataProvider.listGoals()).length);
  await goalButton.click();

  await expect(page).toHaveURL(/\/dashboard\/index\.html#goalsSection/);
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await expect(page.locator('#goalName')).toHaveValue('SIP goal');
  await expect(page.locator('#goalTarget'))
    .toHaveValue(String(Math.round(run.inputs.target)));
  await expect(page.locator('#goalMonthly'))
    .toHaveValue(String(Math.round(run.inputs.monthlySip)));

  // Opening the form wrote nothing; only Save does.
  const goalsAfterOpen = await page.evaluate(async () => (await DataProvider.listGoals()).length);
  expect(goalsAfterOpen).toBe(goalsBefore);

  await page.click('#saveGoalBtn');
  await expect.poll(() => page.evaluate(async () => (await DataProvider.listGoals()).length))
    .toBe(goalsBefore + 1);
  expect(errors).toEqual([]);
});

test('the Planner prefills from the money snapshot without overwriting stored inputs', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page); // income 1,00,000/month, expenses 40,000, DOB 1990-01-01
  await page.goto('/dashboard/planner/index.html');

  await page.click('#plannerTab-income-tax');
  const frame = page.frameLocator('#plannerFrame');
  await expect(frame.locator('#gross')).toHaveValue('1200000');
  await expect(frame.locator('#planStatus')).toContainText('Prefilled from your money snapshot');

  await page.click('#plannerTab-fire-number');
  const expectedAge = await page.evaluate(() => {
    const born = new Date('1990-01-01');
    const now = new Date();
    let age = now.getFullYear() - born.getFullYear();
    if (now.getMonth() < born.getMonth()) age -= 1;
    else if (now.getMonth() === born.getMonth() && now.getDate() < born.getDate()) age -= 1;
    return String(age);
  });
  await expect(frame.locator('#expenses')).toHaveValue('40000');
  await expect(frame.locator('#curAge')).toHaveValue(expectedAge);

  // Stored inputs win: the snapshot never replaces what the user saved here.
  await page.evaluate(() => {
    localStorage.setItem('incomeTaxCalc', JSON.stringify({ gross: '900000' }));
  });
  await page.click('#plannerTab-home-loan');
  await page.click('#plannerTab-income-tax');
  await expect(frame.locator('#gross')).toHaveValue('900000');

  // Prefill is opt-in for the Planner: the plain signed-in tool is untouched.
  await page.goto('/dashboard/tools/fire-number/index.html');
  await expect(page.locator('#expenses')).toHaveValue('50000');
  await expect(page.locator('#curAge')).toHaveValue('30');
  expect(errors).toEqual([]);
});
