import { defineConfig, devices } from '@playwright/test';

// Browser tests of the built app (tests/app, tests/scene, tests/controls, tests/slice and tests/look *.spec.ts). The unit tests stay in vitest.
export default defineConfig({
  testDir: 'tests',
  testMatch: ['app/**/*.spec.ts', 'scene/**/*.spec.ts', 'controls/**/*.spec.ts', 'slice/**/*.spec.ts', 'look/**/*.spec.ts'],
  retries: 0,
  // the throttled benchmarks draw 3D in software: ~200 frames at up to 160 ms each on the CI runner
  timeout: 120_000,
  // one worker: the throttled benchmark (tests/scene/bench.spec.ts) must not share the CPU
  workers: 1,
  reporter: 'list',
  // the heart lies still unless a test plays it (tests/app/beat.spec.ts opens the page as users do)
  use: { baseURL: 'http://localhost:4173/', contextOptions: { reducedMotion: 'reduce' } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173/',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
