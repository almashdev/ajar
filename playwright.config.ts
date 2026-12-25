import { defineConfig } from '@playwright/test';

// Browser end-to-end tests at a phone width (375) and a desktop width (1440), with axe on every page they open. They
// run against the production build on a fresh database (scripts/e2e-browser.sh starts the stack and this runner).
// CI installs Chromium and runs this after the full check; locally CHROME_PATH may point at an installed Chrome.
const PORT = Number(process.env.PORT ?? 3108);
export default defineConfig({
  testDir: 'tests/browser',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, ...(process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {}), trace: 'retain-on-failure', screenshot: 'only-on-failure', reducedMotion: 'reduce' },
  webServer: { command: 'node --experimental-strip-types --no-warnings tests/browser/stack.mjs', url: `http://127.0.0.1:${PORT}/healthz`, reuseExistingServer: false, timeout: 90_000, stdout: 'pipe' },
  // each width is its own visitor, so the per-visitor limits of one run do not stop the other
  projects: [
    { name: 'phone-375', use: { extraHTTPHeaders: { 'cf-connecting-ip': '198.51.100.1' }, browserName: 'chromium', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    { name: 'desktop-1440', use: { extraHTTPHeaders: { 'cf-connecting-ip': '198.51.100.2' }, browserName: 'chromium', viewport: { width: 1440, height: 900 } } }
  ]
});
