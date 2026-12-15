import { defineConfig, devices } from '@playwright/test';

// Browser tests of the built app (tests/app/*.spec.ts). The unit tests stay in vitest.
export default defineConfig({
  testDir: 'tests/app',
  testMatch: '**/*.spec.ts',
  retries: 0,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173/' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173/',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
