import { expect, test } from '@playwright/test';

/**
 * Throttled render benchmark (plan §2, step B2): the whole 3D scene at
 * 390x844 under 4x CPU throttling, the scene in the main view, orbiting every
 * frame. Budget: ≤ 80k triangles, ≤ 60 draw calls, frame ≤ 33 ms.
 *
 * "Frame" is the main-thread time of one interaction frame: applying the
 * orbit and rendering the scene (the WebGL calls up to a pixel read-back that
 * waits for the GPU), measured with performance.now() under throttling. The
 * median must meet the budget and the 90th percentile may exceed it by at
 * most half. Figures go to test-results/scene-bench.json.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

const BUDGET = { triangles: 80_000, drawCalls: 60, frameMs: 33 };
const THROTTLE = 4;
const FRAMES = 90;

interface Hook {
  swap(): void;
  mainContent(): string;
  scene: {
    orbit(dx: number, dy: number): void;
    renderNow(): void;
    stats(): { drawCalls: number; triangles: number; frames: number } | null;
    element: HTMLElement;
  };
}

test('3D scene stays within the frame, triangle and draw-call budget under 4x CPU throttle', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?debug');
  await expect(page.locator('#view-main')).toBeVisible();
  await page.evaluate(() => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    if (app.mainContent() !== 'scene') app.swap();
  });
  await expect(page.locator('#view-main [data-content="scene"] canvas')).toBeVisible();

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

  const result = await page.evaluate(async (frames) => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    const canvas = app.scene.element.querySelector('canvas')!;
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext;
    const px = new Uint8Array(4);
    const next = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
    // warm-up: shader compile, buffer upload
    for (let i = 0; i < 5; i++) {
      app.scene.orbit(4, 0);
      app.scene.renderNow();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      await next();
    }
    const times: number[] = [];
    let stats = app.scene.stats();
    for (let i = 0; i < frames; i++) {
      await next();
      const t0 = performance.now();
      app.scene.orbit(6, i % 20 < 10 ? 1 : -1);
      app.scene.renderNow();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      times.push(performance.now() - t0);
      stats = app.scene.stats();
    }
    const box = canvas.getBoundingClientRect();
    return { times, stats, canvas: { css: [box.width, box.height], px: [canvas.width, canvas.height] } };
  }, FRAMES);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const sorted = [...result.times].sort((a, b) => a - b);
  const q = (p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
  const figures = {
    throttle: THROTTLE,
    viewport: [390, 844],
    canvas: result.canvas,
    frames: result.times.length,
    frameMs: { median: q(0.5), p90: q(0.9), max: sorted[sorted.length - 1] },
    drawCalls: result.stats?.drawCalls,
    triangles: result.stats?.triangles,
    budget: BUDGET,
  };
  await info.attach('scene-bench.json', { body: JSON.stringify(figures, null, 2), contentType: 'application/json' });
  console.log('scene bench', JSON.stringify(figures));

  expect(errors).toEqual([]);
  expect(result.stats).not.toBeNull();
  expect(figures.triangles!).toBeLessThanOrEqual(BUDGET.triangles);
  expect(figures.drawCalls!).toBeLessThanOrEqual(BUDGET.drawCalls);
  expect(figures.frameMs.median).toBeLessThanOrEqual(BUDGET.frameMs);
  expect(figures.frameMs.p90).toBeLessThanOrEqual(BUDGET.frameMs * 1.5);
});

test('dragging the 3D scene in the main view orbits it and redraws', async ({ page }) => {
  await page.goto('./?debug');
  await page.evaluate(() => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    if (app.mainContent() !== 'scene') app.swap();
  });
  const canvas = page.locator('#view-main [data-content="scene"] canvas');
  await expect(canvas).toBeVisible();
  const frames = (): Promise<number> =>
    page.evaluate(() => (window as unknown as { __echoview: Hook }).__echoview.scene.stats()?.frames ?? 0);
  await expect.poll(frames).toBeGreaterThan(0);
  const before = await canvas.screenshot();
  const f0 = await frames();
  const b = (await canvas.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 120, b.y + b.height / 2 + 10, { steps: 8 });
  await page.mouse.up();
  await expect.poll(frames).toBeGreaterThan(f0);
  const after = await canvas.screenshot();
  expect(after.equals(before)).toBe(false);
});
