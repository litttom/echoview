import { defineConfig, devices } from '@playwright/test';

// Browser tests of the built app (tests/app, tests/scene and tests/controls *.spec.ts). The unit tests stay in vitest.
export default defineConfig({
  testDir: 'tests',
  testMatch: ['app/**/*.spec.ts', 'scene/**/*.spec.ts', 'controls/**/*.spec.ts'],
  retries: 0,
  // one worker: the throttled benchmark (tests/scene/bench.spec.ts) must not share the CPU
  workers: 1,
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
