import { expect, test, type Page } from '@playwright/test';
import { rotatePose, tiltPose, type ProbePose } from '../../src/core';
import { DEMO_POSE } from '../../src/scene/pose';
import { viewPreset, type ViewId } from '../../src/views';
import { timeLook } from '../look/page-work';

/**
 * Step B3 (echo image renderer) in the browser at 390x844: the echo canvas
 * paints S1's regions with their shading at the right place, follows the
 * probe pose, sits in the shell's main and inset regions, and stays inside
 * the frame budget under 4x CPU throttling with the 3D scene in the inset.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

const BUDGET = { triangles: 80_000, drawCalls: 60, frameMs: 33 };
const THROTTLE = 4;
const FRAMES = 90;

type Shade = 'blood' | 'tissue' | 'bright' | 'air';
interface EchoRegionState {
  partId: string;
  shade: Shade;
  anchor: { x: number; y: number };
  inSector: boolean;
}
interface EchoState {
  look: boolean;
  pose: ProbePose | null;
  regions: EchoRegionState[];
  labels: number;
  frames: number;
  slices: number;
  pixelRatio: number;
}
interface Hook {
  swap(): void;
  mainContent(): string;
  scene: {
    setPose(pose: ProbePose): void;
    renderNow(): void;
    stats(): { drawCalls: number; triangles: number; frames: number } | null;
    element: HTMLElement;
  };
  echo: {
    element: HTMLCanvasElement;
    renderNow(): void;
    settled(): Promise<void>;
    state(): EchoState;
    pick(x: number, y: number): { partId: string; shade: Shade } | undefined;
    setOptions(o: { labels?: boolean; colour?: boolean; look?: boolean }): void;
    setPose(pose: ProbePose): void;
  };
}

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?debug');
  await expect(page.locator('#view-main [data-content="echo"]')).toBeVisible();
  return errors;
}

/** Set the pose through the shell (one call drives scene and echo), wait for the echo slice, paint. */
async function showPose(page: Page, pose: ProbePose, opts: { labels?: boolean; colour?: boolean; look?: boolean } = {}): Promise<EchoState> {
  return page.evaluate(
    async ([pose, opts]) => {
      const app = (window as unknown as { __echoview: Hook }).__echoview;
      app.echo.setOptions(opts);
      app.scene.setPose(pose);
      await app.echo.settled();
      app.echo.renderNow();
      // with the scan look on, the labels are painted when its picture is there
      const until = performance.now() + 10_000;
      while (opts.look !== false && !app.echo.state().look && performance.now() < until) await new Promise((r) => setTimeout(r, 5));
      return app.echo.state();
    },
    [pose, opts] as const,
  );
}

const TEST_VIEWS: ViewId[] = ['plax', 'psax-mv', 'a4c', 'subcostal-4c'];

for (const id of TEST_VIEWS) {
  test(`${id}: the plain image matches S1's regions (shade at each label point, black outside the sector)`, async ({ page }) => {
    const errors = await open(page);
    const state = await showPose(page, viewPreset(id).pose, { labels: false, colour: false, look: false });
    expect(state.regions.length).toBeGreaterThan(3);
    const samples = await page.evaluate((regions) => {
      const app = (window as unknown as { __echoview: Hook }).__echoview;
      const c = app.echo.element;
      const g = c.getContext('2d')!;
      const k = c.width / c.clientWidth;
      const mean = (x: number, y: number): number => {
        const d = g.getImageData(Math.round(x * k) - 1, Math.round(y * k) - 1, 2, 2).data;
        let s = 0;
        for (let i = 0; i < d.length; i += 4) s += (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
        return s / (d.length / 4);
      };
      // Only label points that S1 placed on their own part (topmost there): when a part is fully
      // covered, S1 falls back to a point that may lie on another part's edge, where a pixel
      // sample mixes two shades.
      const inside = regions
        .filter((r) => r.inSector)
        .map((r) => ({ id: r.partId, top: app.echo.pick(r.anchor.x, r.anchor.y), value: mean(r.anchor.x, r.anchor.y) }))
        .filter((s) => s.top === undefined || s.top.partId === s.id);
      const w = c.clientWidth;
      const h = c.clientHeight;
      const outside = [mean(3, h - 3), mean(w - 3, h - 3), mean(3, 3), mean(w - 3, 3)];
      return { inside, outside };
    }, state.regions);
    let checked = 0;
    for (const s of samples.inside) {
      expect(s.top, `${s.id} anchor is pickable`).toBeDefined();
      const shade = s.top!.shade;
      if (shade === 'blood') expect(s.value, `${s.top!.partId} (blood) is dark`).toBeLessThan(30);
      if (shade === 'tissue') {
        expect(s.value, `${s.top!.partId} (tissue) is mid-grey`).toBeGreaterThanOrEqual(45);
        expect(s.value, `${s.top!.partId} (tissue) is mid-grey`).toBeLessThanOrEqual(165);
      }
      if (shade === 'bright') expect(s.value, `${s.top!.partId} (bright) is bright`).toBeGreaterThanOrEqual(115);
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
    for (const v of samples.outside) expect(v).toBeLessThan(3);
    expect(errors).toEqual([]);
  });
}

test('marker side is on screen right: the index-marker dot and marker-side parts', async ({ page }) => {
  const errors = await open(page);
  // the demo pose turned 90°: the same parts move across the screen
  const a = await showPose(page, DEMO_POSE, { labels: false });
  const b = await showPose(page, rotatePose(DEMO_POSE, 180), { labels: false });
  const w = await page.evaluate(() => (window as unknown as { __echoview: Hook }).__echoview.echo.element.clientWidth);
  // turning the probe by 180° mirrors the image left-right about the centre line
  const common = a.regions.filter((r) => r.inSector && b.regions.some((q) => q.partId === r.partId && q.inSector));
  expect(common.length).toBeGreaterThan(2);
  for (const r of common) {
    const q = b.regions.find((x) => x.partId === r.partId)!;
    expect(Math.abs(r.anchor.x - w / 2 - (w / 2 - q.anchor.x))).toBeLessThan(w * 0.08);
  }
  const marker = await page.evaluate(() => {
    const c = (window as unknown as { __echoview: Hook }).__echoview.echo.element;
    return c.dataset['markerSide'];
  });
  expect(marker).toBe('right');
  expect(errors).toEqual([]);
});

test('the echo image follows setPose, draws labels when asked, and moves between main and inset', async ({ page }) => {
  const errors = await open(page);
  const pose = viewPreset('a4c').pose;
  const on = await showPose(page, pose, { labels: true });
  expect(on.pose).toEqual(JSON.parse(JSON.stringify(pose)));
  expect(on.labels).toBeGreaterThan(2);
  const withLabels = await page.locator('#view-main canvas[data-content="echo"]').screenshot();
  const off = await showPose(page, pose, { labels: false });
  expect(off.labels).toBe(0);
  expect((await page.locator('#view-main canvas[data-content="echo"]').screenshot()).equals(withLabels)).toBe(false);

  // swap: echo into the inset, repainted at the inset's size
  const f0 = off.frames;
  await page.evaluate(() => (window as unknown as { __echoview: Hook }).__echoview.swap());
  await expect(page.locator('#view-inset canvas[data-content="echo"]')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __echoview: Hook }).__echoview.echo.state().frames))
    .toBeGreaterThan(f0);
  const size = await page.evaluate(() => {
    const c = (window as unknown as { __echoview: Hook }).__echoview.echo.element;
    const s = (window as unknown as { __echoview: Hook }).__echoview.echo.state();
    return { w: c.width, cw: c.clientWidth, ratio: s.pixelRatio, inset: document.getElementById('view-inset')!.clientWidth };
  });
  expect(size.cw).toBe(size.inset);
  expect(size.w).toBe(Math.round(size.cw * size.ratio));
  expect(errors).toEqual([]);
});

const quantile = (xs: readonly number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
};

test('echo image in the main view stays within the frame budget under 4x CPU throttle, scene in the inset', async ({ page }, info) => {
  await timeLook(page);
  const errors = await open(page);
  await showPose(page, DEMO_POSE);
  const lookShown = () => page.evaluate(() => (window as unknown as { __echoview: Hook }).__echoview.echo.state().look);
  await expect.poll(lookShown).toBe(true); // measured with the ultrasound look on
  const poses = Array.from({ length: FRAMES }, (_, i) => tiltPose(rotatePose(DEMO_POSE, 2 * i), 10 * Math.sin(i / 8)));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  const result = await page.evaluate(async (poses) => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    const g = app.echo.element.getContext('2d')!;
    const next = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
    const longTasks: number[] = [];
    const obs = new PerformanceObserver((l) => {
      for (const e of l.getEntries()) longTasks.push(e.duration);
    });
    obs.observe({ type: 'longtask', buffered: false });
    const frame = (i: number): void => {
      app.scene.setPose(poses[i % poses.length]!);
      app.echo.renderNow();
      app.scene.renderNow();
    };
    for (let i = 0; i < 5; i++) {
      frame(i);
      await next();
    }
    // what the page does when the scan look's worker answers belongs to the frame it falls in
    const lookMs = (): number => window.__lookWork.splice(0).reduce((a, b) => a + b, 0);
    lookMs();
    const slices0 = app.echo.state().slices;
    const cpuMs: number[] = [];
    const rasterMs: number[] = [];
    let maxCalls = 0;
    let maxTriangles = 0;
    for (let i = 0; i < poses.length; i++) {
      await next();
      const t0 = performance.now();
      frame(i);
      cpuMs.push(performance.now() - t0 + lookMs());
      const s = app.scene.stats();
      maxCalls = Math.max(maxCalls, s?.drawCalls ?? 0);
      maxTriangles = Math.max(maxTriangles, s?.triangles ?? 0);
    }
    const slicesDuring = app.echo.state().slices - slices0;
    // let the scene sweep's last frames finish before the echo-only sweep, so neither is charged for the other
    await app.echo.settled();
    await new Promise((r) => setTimeout(r, 300));
    const sceneLongTasks = longTasks.splice(0);
    // the echo image alone (no 3D scene work): pose changes and paints must not block the page
    const echoMs: number[] = [];
    for (let i = 0; i < poses.length; i++) {
      await next();
      const t0 = performance.now();
      app.echo.setPose(poses[i]!);
      app.echo.renderNow();
      echoMs.push(performance.now() - t0 + lookMs());
    }
    await new Promise((r) => setTimeout(r, 200));
    const echoLongTasks = longTasks.splice(0);
    for (let i = 0; i < 30; i++) {
      await next();
      const t0 = performance.now();
      app.echo.renderNow();
      g.getImageData(0, 0, 1, 1);
      rasterMs.push(performance.now() - t0);
    }
    obs.disconnect();
    const c = app.echo.element;
    return { cpuMs, echoMs, rasterMs, maxCalls, maxTriangles, slicesDuring, sceneLongTasks, echoLongTasks, canvas: { css: [c.clientWidth, c.clientHeight], px: [c.width, c.height] } };
  }, poses);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const figures = {
    throttle: THROTTLE,
    viewport: [390, 844],
    canvas: result.canvas,
    frames: result.cpuMs.length,
    frameMs: { median: quantile(result.cpuMs, 0.5), p90: quantile(result.cpuMs, 0.9) },
    echoPaintWithReadbackMs: { median: quantile(result.rasterMs, 0.5), p90: quantile(result.rasterMs, 0.9) },
    echoOnlyFrameMs: { median: quantile(result.echoMs, 0.5), p90: quantile(result.echoMs, 0.9) },
    slicesDuringSweep: result.slicesDuring,
    longTasksMs: { withScene: result.sceneLongTasks, echoOnly: result.echoLongTasks },
    drawCalls: result.maxCalls,
    triangles: result.maxTriangles,
    budget: BUDGET,
  };
  await info.attach('echo-bench.json', { body: JSON.stringify(figures, null, 2), contentType: 'application/json' });
  console.log('echo bench', JSON.stringify(figures));

  expect(errors).toEqual([]);
  expect(figures.drawCalls).toBeGreaterThan(0);
  expect(figures.drawCalls).toBeLessThanOrEqual(BUDGET.drawCalls);
  expect(figures.triangles).toBeLessThanOrEqual(BUDGET.triangles);
  expect(figures.frameMs.median).toBeLessThanOrEqual(BUDGET.frameMs);
  expect(figures.frameMs.p90).toBeLessThanOrEqual(BUDGET.frameMs * 1.5);
  // The echo image's own work (slicing in the worker, paint) makes no main-thread task of 50 ms or
  // more; one GC pause allowed. Long tasks of the sweep with the scene are reported, not asserted:
  // they come from the 3D scene's pose changes under SwiftShader (also there with the echo off; B2's
  // raster caveat), not from the echo image.
  expect(result.echoLongTasks.length).toBeLessThanOrEqual(1);
  expect(figures.echoOnlyFrameMs.median).toBeLessThanOrEqual(BUDGET.frameMs);
  // the image keeps following the probe during the sweep, not only at the end
  expect(figures.slicesDuringSweep).toBeGreaterThanOrEqual(5);
  await expect.poll(lookShown).toBe(true);
});
