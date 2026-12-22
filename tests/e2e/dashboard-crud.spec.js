// Full authenticated dashboard CRUD and filters, driven through the real UI.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, addAccount, addTransaction, answerConfirm,
} = require('./helpers');

test.describe('dashboard records', () => {
  test.beforeEach(async ({ page }) => {
    await createProfile(page);
  });

  test('accounts and transactions: balances, filters, edit and delete', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'HDFC Savings', balance: '100000' });

    await addTransaction(page, { amount: '1500', note: 'Lunch test', category: 'food' });
    await expect(page.locator('#accountsList')).toContainText('98,500');
    await expect(page.locator('#monthExpense')).toContainText('1,500');

    await addTransaction(page, { type: 'income', amount: '5000', note: 'Salary test', category: 'other' });
    await expect(page.locator('#accountsList')).toContainText('1,03,500');
    await expect(page.locator('#monthIncome')).toContainText('5,000');

    // Filters are collapsed by default; open them, then search.
    await page.click('#txFilters > summary');
    await expect(page.locator('#txFilters')).toHaveAttribute('open', '');
    await page.fill('#txSearch', 'Lunch');
    await expect(page.locator('#txCount')).toHaveText('Showing 1 of 1 transactions');
    await page.selectOption('#txTypeFilter', 'income');
    await expect(page.locator('#txList')).toContainText('No transactions match these filters.');
    await page.click('#txReset');
    await expect(page.locator('#txCount')).toHaveText('Showing 2 of 2 transactions');

    const lunch = page.locator('.tx-row').filter({ hasText: 'Lunch test' });
    await lunch.getByRole('button', { name: /Edit transaction/ }).click();
    await page.fill('#txAmount', '2000');
    await page.click('#saveTxBtn');
    await expect(page.locator('#accountsList')).toContainText('1,03,000');

    const edited = page.locator('.tx-row').filter({ hasText: 'Lunch test' });
    await edited.getByRole('button', { name: /Delete transaction/ }).click();
    await answerConfirm(page);
    await expect(page.locator('#txList')).not.toContainText('Lunch test');
    await expect(page.locator('#accountsList')).toContainText('1,05,000');
    expect(errors).toEqual([]);
  });

  test('transaction add is blocked until an account exists', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await page.click('#addTxBtn');
    await expect(page.locator('#accountForm')).toBeVisible();
    await expect(page.locator('#accountError')).toContainText('Add an account first');
    await expect(page.locator('#txForm')).not.toBeVisible();
    expect(errors).toEqual([]);
  });

  test('account type options are limited to current stores', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await page.click('#addAccountBtn');
    const options = await page.locator('#accType option').evaluateAll((els) => els.map((el) => el.value));
    expect(options).toEqual(['bank', 'cash', 'credit']);
    expect(errors).toEqual([]);
  });

  test('goals and loans: add, edit, totals and delete', async ({ page }) => {
    const errors = attachDiagnostics(page);

    await page.click('#addGoalBtn');
    await page.fill('#goalName', 'Emergency Fund');
    await page.fill('#goalTarget', '200000');
    await page.fill('#goalSaved', '50000');
    await page.fill('#goalDate', '2027-12-31');
    await page.fill('#goalMonthly', '5000');
    await page.click('#saveGoalBtn');
    await expect(page.locator('#goalList')).toContainText('Emergency Fund');
    await expect(page.locator('#goalList')).toContainText('50,000');

    // Click and sample focus in one task: modal focus must be synchronous,
    // otherwise a fast fill can land in the previously focused field.
    const focusAfterEdit = await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('.goal-row'))
        .find((el) => el.textContent.includes('Emergency Fund'));
      row.querySelector('[data-edit-goal]').click();
      return document.activeElement && document.activeElement.id;
    });
    expect(focusAfterEdit).toBe('goalName');
    await expect(page.locator('#goalName')).toHaveValue('Emergency Fund');
    await page.fill('#goalSaved', '75000');
    await expect(page.locator('#goalName')).toHaveValue('Emergency Fund');
    await page.click('#saveGoalBtn');
    await expect(page.locator('#goalList')).toContainText('75,000');

    await page.click('#addLoanBtn');
    await page.fill('#loanName', 'Home Loan');
    await page.selectOption('#loanType', 'home');
    await page.fill('#loanPrincipal', '3000000');
    await page.fill('#loanRate', '8.5');
    await page.fill('#loanMonths', '240');
    await page.click('#saveLoanBtn');
    await expect(page.locator('#loanList')).toContainText('Home Loan');
    await expect(page.locator('#loanTotalOutstanding')).toContainText('30,00,000');

    await page.locator('.loan-row').filter({ hasText: 'Home Loan' })
      .getByRole('button', { name: /Delete loan/ }).click();
    await answerConfirm(page);
    await expect(page.locator('#loanList')).toContainText('No loans yet');
    await expect(page.locator('#loanTotalOutstanding')).toContainText('₹0');
    expect(errors).toEqual([]);
  });

  test('budget actuals and holdings: totals, month navigation, delete', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Cash', type: 'cash', balance: '10000' });
    await addTransaction(page, { amount: '1500', note: 'Groceries', category: 'food' });

    await page.click('#editBudgetBtn');
    await page.fill('#budget_food', '5000');
    await page.click('#saveBudgetBtn');
    await expect(page.locator('#budgetTotalLimit')).toContainText('5,000');
    await expect(page.locator('#budgetTotalActual')).toContainText('1,500');
    await expect(page.locator('#budgetStatus')).toHaveText('On track');

    await page.click('#budgetPrev');
    await expect(page.locator('#budgetStatus')).toHaveText('No budget set for this month');
    await page.click('#budgetToday');
    await expect(page.locator('#budgetStatus')).toHaveText('On track');

    await page.click('#addHoldingBtn');
    await page.fill('#holdingName', 'PPF');
    await page.selectOption('#holdingType', 'ppf');
    await page.fill('#holdingInvestedInput', '100000');
    await page.fill('#holdingCurrent', '120000');
    await page.click('#saveHoldingBtn');
    await expect(page.locator('#holdingCount')).toHaveText('1 holding');
    await expect(page.locator('#holdingValue')).toContainText('1,20,000');
    await expect(page.locator('#holdingGain')).toContainText('+20%');

    await page.locator('.holding-row').filter({ hasText: 'PPF' })
      .getByRole('button', { name: /Edit holding/ }).click();
    await page.click('#deleteHoldingBtn');
    await answerConfirm(page);
    await expect(page.locator('#holdingCount')).toHaveText('0 holdings');
    expect(errors).toEqual([]);
  });

  test('deleting an account needs its typed name and removes its transactions', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Cash Wallet', balance: '5000' });
    await addTransaction(page, { amount: '400', note: 'Auto fare', category: 'transport' });
    await expect(page.locator('#accountsList')).toContainText('Cash Wallet');

    const del = page.locator('[data-del-account]').first();
    await del.click();
    const accept = page.locator('.vm-confirm-accept');
    await expect(page.locator('.vm-confirm-message')).toContainText('Cash Wallet');
    await expect(accept, 'a typed gate must start disabled').toBeDisabled();
    await page.fill('#vmConfirmText', 'Cash');
    await expect(accept).toBeDisabled();

    // Cancel keeps both the account and its transaction.
    await page.locator('.vm-confirm-cancel').click();
    await expect(page.locator('#accountsList')).toContainText('Cash Wallet');
    await expect(page.locator('#txList')).toContainText('Auto fare');

    await del.click();
    await page.fill('#vmConfirmText', 'Cash Wallet');
    await expect(accept).toBeEnabled();
    await accept.click();
    await expect(page.locator('#accountsList')).toContainText('No accounts yet');
    await expect(page.locator('#txList')).toContainText('No transactions yet');
    expect(errors).toEqual([]);
  });
});
