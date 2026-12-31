import { expect, test } from '@playwright/test';
import { viewPreset } from '../../src/views';
import { MOTION_BUDGET as BUDGET } from '../../src/slice/budget';

/**
 * The loop as users will get it (plan step K1): built in the worker while the
 * page, throttled 4x, plays. The time here is by the clock, from the new pose
 * to its last phase. `motion.spec.ts` measures the builder at phone speed.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

interface Hook {
  beat: { start(): void; ready(): Promise<void>; figures(): { loopFrames: number; echoFrames: number; meshLoopMs: number; echoLoopMs: number; echoLoopWallMs: number } };
  echo: { state(): { inWorker: boolean } };
  scene: { setPose(p: unknown): void };
}

test('a new pose has its whole loop within the budget by the clock, while the heart plays', async ({ page }, info) => {
  await page.goto('./?debug');
  await expect(page.locator('#view-main canvas[data-content="echo"]')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const runs = await page.evaluate(async (poses) => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    app.beat.start();
    await app.beat.ready();
    const out = [];
    for (const pose of poses) {
      app.scene.setPose(pose);
      await app.beat.ready();
      out.push({ ...app.beat.figures(), inWorker: app.echo.state().inWorker });
    }
    return out;
  }, (['a4c', 'psax-pm', 'plax'] as const).map((id) => viewPreset(id).pose));
  const figures = { wallMs: runs.map((r) => r.echoLoopWallMs), buildMs: runs.map((r) => r.echoLoopMs) };
  console.log('worker loop bench', JSON.stringify(figures));
  await info.attach('worker-loop-bench.json', { body: JSON.stringify(figures, null, 2), contentType: 'application/json' });
  for (const r of runs) {
    expect(r.inWorker).toBe(true);
    expect(r.echoFrames).toBe(r.loopFrames);
    expect(r.echoLoopWallMs).toBeLessThanOrEqual(BUDGET.nextPoseLoopMs);
  }
});

test('the first loop is there within the budget by the clock, from pressing play on a page that is still busy', async ({ page }, info) => {
  await page.goto('./?debug');
  await expect(page.locator('#view-main canvas[data-content="echo"]')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const r = await page.evaluate(async () => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    const t0 = performance.now();
    app.beat.start();
    await app.beat.ready();
    return { ...app.beat.figures(), clockMs: performance.now() - t0, inWorker: app.echo.state().inWorker };
  });
  const figures = { clockMs: r.clockMs, echoWallMs: r.echoLoopWallMs, meshLoopMs: r.meshLoopMs };
  console.log('first loop bench', JSON.stringify(figures));
  await info.attach('first-loop-bench.json', { body: JSON.stringify(figures, null, 2), contentType: 'application/json' });
  expect(r.inWorker).toBe(true);
  expect(r.echoFrames).toBe(r.loopFrames);
  expect(r.clockMs).toBeLessThanOrEqual(BUDGET.firstLoopMs);
});
