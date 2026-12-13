import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4181/wedding_invitation_ms/',
    browserName: 'chromium',
    channel: process.platform === 'win32' ? 'chrome' : undefined,
    headless: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  webServer: { command: 'node scripts/serve.mjs', env: { PORT: '4181' }, url: 'http://127.0.0.1:4181', reuseExistingServer: false }
});
