import { defineConfig } from '@playwright/test';

// Fixed and dedicated so the server and every Playwright worker see the same
// directory. prepare-e2e.mjs removes only this disposable directory per run.
const e2eDataDir = './data/e2e';
process.env.ASTREE_E2E_DIR = e2eDataDir;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  // A loaded CI runner can pause disk writes for several seconds.
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4318',
    headless: true,
  },
  webServer: {
    command: 'node scripts/prepare-e2e.mjs && node dist/server/index.js',
    url: 'http://127.0.0.1:4318/health',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ASTREE_DATA_DIR: e2eDataDir,
      // Dedicated E2E instance: keep production defaults unchanged while
      // allowing the complete multi-journey suite to run in one minute.
      ASTREE_RATE_LIMIT_MAX_REQUESTS: '1000',
      ASTREE_RATE_LIMIT_WINDOW_MS: '60000',
    },
  },
});
