import { expect, test, type Page } from '@playwright/test';
import { rotatePose, tiltPose, type ProbePose } from '../../src/core';
import { DEMO_POSE } from '../../src/scene/pose';

/**
 * Throttled render benchmark (plan §2, step B2): the whole 3D scene in the
 * main view at 390x844 under 4x CPU throttling. Each frame orbits the camera,
 * moves the probe (a new pose, so the fan is rebuilt) and renders, as a drag
 * on the scene or a probe control would. Budget: ≤ 80k triangles, ≤ 60 draw
 * calls, frame ≤ 33 ms.
 *
 * "Frame" is the main thread's work for one such frame (orbit, pose, render
 * up to the last WebGL call), timed with performance.now(). That is what CPU
 * throttling slows. The median must meet the budget, the 90th percentile may
 * exceed it by at most half.
 *
 * Not asserted, but reported (`rasterMs`): the same frame plus a one-pixel
 * read-back that waits for the drawing to finish. Headless Chromium draws
 * with SwiftShader, a software GPU in another process that CDP does not
 * throttle and that runs ~4x slower on the CI runner than on a laptop, so
 * that figure measures the test machine's CPU rasterising, not a phone GPU.
 * Figures are printed (the CI log keeps them) and attached to the report.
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
    zoom(ratio: number): void;
    setPose(pose: ProbePose): void;
    renderNow(): void;
    stats(): { drawCalls: number; triangles: number; frames: number } | null;
    element: HTMLElement;
  };
}

async function sceneInMain(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?debug');
  await expect(page.locator('#view-main')).toBeVisible();
  await page.evaluate(() => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    if (app.mainContent() !== 'scene') app.swap();
  });
  await expect(page.locator('#view-main [data-content="scene"] canvas')).toBeVisible();
  return errors;
}

const quantile = (xs: readonly number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
};

test('3D scene stays within the frame, triangle and draw-call budget under 4x CPU throttle', async ({ page }, info) => {
  const errors = await sceneInMain(page);
  // a probe sweep: rotate and tilt the demo pose a little every frame
  const poses = Array.from({ length: FRAMES }, (_, i) => tiltPose(rotatePose(DEMO_POSE, 2 * i), 10 * Math.sin(i / 8)));

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  const result = await page.evaluate(async (poses) => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    const canvas = app.scene.element.querySelector('canvas')!;
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext;
    const px = new Uint8Array(4);
    const next = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
    const frame = (i: number): void => {
      app.scene.orbit(6, i % 20 < 10 ? 1 : -1);
      app.scene.setPose(poses[i % poses.length]!);
      app.scene.renderNow();
    };
    // warm-up: shader compile, buffer upload
    for (let i = 0; i < 5; i++) {
      frame(i);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      await next();
    }
    const cpuMs: number[] = [];
    const rasterMs: number[] = [];
    let hasStats = true;
    let maxCalls = 0;
    let maxTriangles = 0;
    for (let i = 0; i < poses.length; i++) {
      await next();
      const t0 = performance.now();
      frame(i);
      cpuMs.push(performance.now() - t0);
      const s = app.scene.stats();
      if (!s) hasStats = false;
      maxCalls = Math.max(maxCalls, s?.drawCalls ?? 0);
      maxTriangles = Math.max(maxTriangles, s?.triangles ?? 0);
    }
    for (let i = 0; i < 30; i++) {
      await next();
      const t0 = performance.now();
      frame(i);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      rasterMs.push(performance.now() - t0);
    }
    const box = canvas.getBoundingClientRect();
    return {
      cpuMs,
      rasterMs,
      hasStats,
      maxCalls,
      maxTriangles,
      canvas: { css: [box.width, box.height], px: [canvas.width, canvas.height] },
    };
  }, poses);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const figures = {
    throttle: THROTTLE,
    viewport: [390, 844],
    canvas: result.canvas,
    frames: result.cpuMs.length,
    frameMs: { median: quantile(result.cpuMs, 0.5), p90: quantile(result.cpuMs, 0.9) },
    rasterMs: { median: quantile(result.rasterMs, 0.5), p90: quantile(result.rasterMs, 0.9) },
    drawCalls: result.maxCalls,
    triangles: result.maxTriangles,
    budget: BUDGET,
  };
  await info.attach('scene-bench.json', { body: JSON.stringify(figures, null, 2), contentType: 'application/json' });
  console.log('scene bench', JSON.stringify(figures));

  expect(errors).toEqual([]);
  expect(result.hasStats).toBe(true);
  expect(figures.drawCalls).toBeGreaterThan(0);
  expect(figures.drawCalls).toBeLessThanOrEqual(BUDGET.drawCalls);
  expect(figures.triangles).toBeLessThanOrEqual(BUDGET.triangles);
  expect(figures.frameMs.median).toBeLessThanOrEqual(BUDGET.frameMs);
  expect(figures.frameMs.p90).toBeLessThanOrEqual(BUDGET.frameMs * 1.5);
});

async function framesDrawn(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __echoview: Hook }).__echoview.scene.stats()?.frames ?? 0);
}

test('dragging the 3D scene in the main view orbits it and redraws', async ({ page }) => {
  const errors = await sceneInMain(page);
  const canvas = page.locator('#view-main [data-content="scene"] canvas');
  await expect.poll(() => framesDrawn(page)).toBeGreaterThan(0);
  const before = await canvas.screenshot();
  const f0 = await framesDrawn(page);
  const b = (await canvas.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 120, b.y + b.height / 2 + 10, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => framesDrawn(page)).toBeGreaterThan(f0);
  expect((await canvas.screenshot()).equals(before)).toBe(false);
  expect(errors).toEqual([]);
});

test('a new probe pose moves the fan on screen', async ({ page }) => {
  const errors = await sceneInMain(page);
  const canvas = page.locator('#view-main [data-content="scene"] canvas');
  await expect.poll(() => framesDrawn(page)).toBeGreaterThan(0);
  const before = await canvas.screenshot();
  const f0 = await framesDrawn(page);
  const turned = rotatePose(DEMO_POSE, 90);
  await page.evaluate((p) => (window as unknown as { __echoview: Hook }).__echoview.scene.setPose(p), turned);
  await expect.poll(() => framesDrawn(page)).toBeGreaterThan(f0);
  expect((await canvas.screenshot()).equals(before)).toBe(false);
  expect(errors).toEqual([]);
});
