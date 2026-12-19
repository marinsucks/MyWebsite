import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node server.mjs',
      url: 'http://127.0.0.1:4174/health',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'npm exec -- vite preview --host 127.0.0.1 --port 4173 --strictPort',
      cwd: '../frontend',
      url: 'http://127.0.0.1:4173/contact',
      env: { API_PROXY_TARGET: 'http://127.0.0.1:4175', NODE_ENV: 'production' },
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
