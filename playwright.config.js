// playwright.config.js — release-test harness for VittiMoney.
// Runs every test against a plain static server so the checks do not depend on
// a deploy, a live database or a manually prepared browser profile.

const { defineConfig } = require('@playwright/test');

const PORT = Number(process.env.VM_TEST_PORT || 3000);
const baseURL = `http://127.0.0.1:${PORT}`;
// Parallel contexts made artifact cleanup flaky (browserContext.close:
// ENOENT on .trace/.network). The release gate runs deterministically with one
// worker; larger runners can opt into more via VM_TEST_WORKERS.
const requestedWorkers = Number(process.env.VM_TEST_WORKERS);
const workers = Number.isInteger(requestedWorkers) && requestedWorkers > 0
  ? requestedWorkers
  : 1;

module.exports = defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  outputDir: 'test-results',
  use: {
    baseURL,
    viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    cwd: __dirname,
  },
});
