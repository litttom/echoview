import { expect, test, type Page } from '@playwright/test';
import { rotatePose, tiltPose, type ProbePose } from '../../src/core';
import { viewPreset } from '../../src/views';
import { MOTION_BUDGET as BUDGET } from '../../src/slice/budget';
import { timeLook } from '../look/page-work';

/**
 * The beating heart against its budgets (plan step K1; docs/echoview-v2.md
 * "Motion budget"), at 390x844 and 4x CPU throttle. CDP throttles the page's
 * main thread but not its workers, so build times are measured with the
 * worker taken away: the same builder then runs on the throttled main thread.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

const THROTTLE = 4;

interface Beat {
  start(): void;
  stop(): void;
  ready(): Promise<void>;
  show(frame: number): void;
  figures(): { phases: number; echoFrames: number; sceneFrames: number; echoLoopMs: number; meshLoopMs: number; bytes: { echo: number; scene: number; builder: number } };
}
interface Hook {
  swap(): void;
  mainContent(): string;
  beat: Beat;
  echo: { settled(): Promise<void>; setOptions(o: { look: boolean }): void;
    renderNow(): void; element: HTMLCanvasElement; state(): { frame: number | null; inWorker: boolean; failed: boolean; slices: number } };
  scene: { setPose(p: ProbePose): void; renderNow(): void; stats(): { drawCalls: number; triangles: number } | null; element: HTMLElement };
}
type W = { __echoview: Hook };

const quantile = (xs: readonly number[], p: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]!;

async function open(page: Page, query = '?debug'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`./${query}`);
  await expect(page.locator('#view-main canvas[data-content="echo"]')).toBeVisible();
  return errors;
}
const throttle = async (page: Page, rate: number): Promise<void> => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
};
const report = (name: string, figures: unknown): void => console.log(name, JSON.stringify(figures));

test('users do not see any motion or control for it until R2', async ({ page }) => {
  const errors = await open(page, '');
  const main = page.locator('#view-main canvas[data-content="echo"]');
  // the first image comes from the worker: wait until it is drawn, then let the layout settle
  await main.evaluate(async (c: HTMLCanvasElement) => {
    const drawn = () => c.width > 0 && c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v > 0);
    while (!drawn()) await new Promise((r) => setTimeout(r, 50));
  });
  // the scan look replaces the plain image when its first picture is ready
  await expect(page.locator('#view-main .look-canvas')).toBeVisible();
  await page.waitForTimeout(500);
  const before = await main.screenshot();
  await page.waitForTimeout(700);
  expect((await main.screenshot()).equals(before)).toBe(true);
  await expect(page.getByRole('button', { name: /play|pause|beat/i })).toHaveCount(0);
  expect(await page.evaluate(() => '__echoview' in window)).toBe(false);
  expect(errors).toEqual([]);
});

test('the left ventricle beats in the echo image and in 3D, and stopping gives the still heart back', async ({ page }) => {
  const errors = await open(page);
  const shots = await page.evaluate(async () => {
    const app = (window as unknown as W).__echoview;
    app.echo.setOptions({ look: false }); // compared pixel by pixel: the plain image holds all of it on one canvas
    await app.echo.settled();
    app.echo.renderNow();
    app.scene.renderNow();
    const gl = app.scene.element.querySelector('canvas')!;
    const both = (): string[] => {
      app.echo.renderNow();
      app.scene.renderNow();
      return [app.echo.element.toDataURL(), gl.toDataURL()];
    };
    const still = both();
    app.beat.start();
    await app.beat.ready();
    app.beat.show(0);
    const diastole = both();
    app.beat.show(8); // a third of the way through the beat: end-systole
    const systole = both();
    app.beat.stop();
    await app.echo.settled();
    const after = both();
    return { still, diastole, systole, after, frame: app.echo.state().frame };
  });
  for (const k of [0, 1]) {
    expect(shots.systole[k], `view ${k}`).not.toBe(shots.diastole[k]);
    expect(shots.after[k], `view ${k}`).toBe(shots.still[k]);
  }
  expect(shots.frame).toBeNull();
  expect(errors).toEqual([]);
});

test('playback: each frame of both views fits the budget under 4x CPU throttle', async ({ page }, info) => {
  await timeLook(page);
  const errors = await open(page);
  await page.evaluate(async () => {
    const app = (window as unknown as W).__echoview;
    app.beat.start();
    await app.beat.ready();
  });
  await throttle(page, THROTTLE);
  const run = (main: 'echo' | 'scene') =>
    page.evaluate(async (main) => {
      const app = (window as unknown as W).__echoview;
      if (app.mainContent() !== main) app.swap();
      const next = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
      const { phases } = app.beat.figures();
      window.__lookWork.length = 0;
      const echo: number[] = [];
      const scene: number[] = [];
      const both: number[] = [];
      const look: number[] = [];
      let calls = 0;
      let triangles = 0;
      // the first round prepares each phase for this size; it counts too
      for (let i = 0; i < phases * 4; i++) {
        await next();
        const t0 = performance.now();
        app.beat.show(i % phases);
        app.echo.renderNow();
        const t1 = performance.now();
        app.scene.renderNow();
        const t2 = performance.now();
        echo.push(t1 - t0);
        scene.push(t2 - t1);
        // the scan look comes back from its worker: putting it up, and the labels on it, is part of the frame
        for (let k = 0; k < 60 && window.__lookWork.length === 0; k++) await next();
        look.push(window.__lookWork.splice(0).reduce((a, b) => a + b, 0));
        both.push(t2 - t0 + look.at(-1)!);
        const s = app.scene.stats();
        calls = Math.max(calls, s?.drawCalls ?? 0);
        triangles = Math.max(triangles, s?.triangles ?? 0);
      }
      return { echo, scene, look, both, calls, triangles };
    }, main);
  const figures: Record<string, unknown> = {};
  for (const main of ['echo', 'scene'] as const) {
    const r = await run(main);
    const q = (xs: number[]) => ({ median: quantile(xs, 0.5), p90: quantile(xs, 0.9) });
    figures[`${main}InMain`] = { echoMs: q(r.echo), sceneMs: q(r.scene), lookMs: q(r.look), frameMs: q(r.both), drawCalls: r.calls, triangles: r.triangles };
    expect(r.calls).toBeGreaterThan(0);
    expect(quantile(r.look, 0.5), 'the look was drawn and timed').toBeGreaterThan(0);
    expect(r.calls).toBeLessThanOrEqual(BUDGET.drawCalls);
    expect(r.triangles).toBeLessThanOrEqual(BUDGET.triangles);
    expect(quantile(r.both, 0.5)).toBeLessThanOrEqual(BUDGET.frameMs);
    expect(quantile(r.both, 0.9)).toBeLessThanOrEqual(BUDGET.frameMs * 1.5);
  }
  report('playback bench', figures);
  await info.attach('playback-bench.json', { body: JSON.stringify(figures, null, 2), contentType: 'application/json' });
  expect(errors).toEqual([]);
});

test('building the loop at phone speed, and the memory it holds, fit the budget', async ({ page }, info) => {
  await page.addInitScript(() => {
    // only the builder's worker: the scan look keeps its own, as on a phone
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (!String(url).includes('look.worker')) throw new Error('no worker for the builder');
        super(url, options);
      }
    };
  });
  const errors = await open(page);
  await page.evaluate(() => (window as unknown as W).__echoview.echo.settled());
  await throttle(page, THROTTLE);
  const heap = async (): Promise<number> => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize;
  };
  const before = await heap();
  const first = await page.evaluate(async () => {
    const app = (window as unknown as W).__echoview;
    app.beat.start();
    await app.beat.ready();
    return { ...app.beat.figures(), inWorker: app.echo.state().inWorker };
  });
  // a new pose reuses the meshes: only the slices are made again
  const again = await page.evaluate(async (pose) => {
    const app = (window as unknown as W).__echoview;
    app.scene.setPose(pose);
    await app.beat.ready();
    return app.beat.figures();
  }, viewPreset('a4c').pose);
  const jsHeap = (await heap()) - before;
  const bytes = again.bytes.echo + again.bytes.scene + again.bytes.builder;
  const figures = { throttle: THROTTLE, phases: first.phases, firstLoopMs: first.echoLoopMs, firstMeshesMs: first.meshLoopMs, nextPoseLoopMs: again.echoLoopMs, bytes: again.bytes, jsHeap };
  report('loop bench', figures);
  await info.attach('loop-bench.json', { body: JSON.stringify(figures, null, 2), contentType: 'application/json' });
  expect(first.inWorker).toBe(false);
  await expect(page.locator('#view-main .look-canvas')).toBeVisible();
  expect(first.phases).toBe(BUDGET.phases);
  expect(first.echoFrames).toBe(BUDGET.phases);
  expect(first.sceneFrames).toBe(BUDGET.phases);
  expect(first.echoLoopMs).toBeGreaterThan(0);
  expect(Math.max(first.echoLoopMs, first.meshLoopMs)).toBeLessThanOrEqual(BUDGET.firstLoopMs);
  expect(again.echoLoopMs).toBeLessThanOrEqual(BUDGET.nextPoseLoopMs);
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThanOrEqual(BUDGET.memoryBytes);
  expect(jsHeap).toBeLessThanOrEqual(BUDGET.memoryBytes);
  expect(errors).toEqual([]);
});

test('a moving probe still shows a beating heart', async ({ page }, info) => {
  const errors = await open(page);
  const home = viewPreset('plax').pose;
  const poses = Array.from({ length: 120 }, (_, i) => tiltPose(rotatePose(home, i / 4), 6 * Math.sin(i / 10)));
  await page.evaluate(async () => {
    const app = (window as unknown as W).__echoview;
    app.beat.start();
    await app.beat.ready();
  });
  await throttle(page, THROTTLE);
  const r = await page.evaluate(async (poses) => {
    const app = (window as unknown as W).__echoview;
    const seen = new Set<number>();
    const work: number[] = [];
    const slices0 = app.echo.state().slices;
    const t0 = performance.now();
    let i = 0;
    while (performance.now() - t0 < 2000) {
      await new Promise((f) => requestAnimationFrame(f));
      const a = performance.now();
      app.scene.setPose(poses[i++ % poses.length]!);
      work.push(performance.now() - a);
      const f = app.echo.state().frame;
      if (f !== null) seen.add(f);
    }
    await app.beat.ready();
    return { phasesSeen: seen.size, slices: app.echo.state().slices - slices0, settledFrames: app.beat.figures().echoFrames, work };
  }, poses);
  const figures = { phasesSeen: r.phasesSeen, poseMs: quantile(r.work, 0.5), settledFrames: r.settledFrames };
  report('moving probe bench', figures);
  await info.attach('moving-bench.json', { body: JSON.stringify(figures, null, 2), contentType: 'application/json' });
  expect(r.phasesSeen).toBeGreaterThanOrEqual(BUDGET.movingPhases);
  expect(quantile(r.work, 0.5)).toBeLessThanOrEqual(BUDGET.frameMs);
  // once it stops, the loop is whole again
  expect(r.settledFrames).toBe(BUDGET.phases);
  expect(errors).toEqual([]);
});
