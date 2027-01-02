import { expect, test, type Page } from '@playwright/test';
import { NAMED_CONDITIONS } from '../../src/pathology/conditions';
import { MOTION_BUDGET as BUDGET } from '../../src/slice/budget';

/**
 * The named conditions in the app (plan steps P2 and P3): reachable with ?debug&condition=<id> only,
 * beating, named and tappable in both views, and within the motion budgets
 * (docs/echoview-v2.md) at 390x844 and 4x CPU throttle.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

interface Beat {
  start(): void;
  ready(): Promise<void>;
  show(i: number): void;
  figures(): { phases: number; loopFrames: number; echoFrames: number; sceneFrames: number; echoLoopMs: number; meshLoopMs: number; bytes: { echo: number; scene: number; builder: number } };
}
interface Hook {
  swap(): void;
  mainContent(): string;
  highlight(): string | null;
  controls: { setPreset(id: string): void };
  beat: Beat;
  beatWith(id: string): Beat;
  echo: { settled(): Promise<void>; renderNow(): void; pick(x: number, y: number): { partId: string } | undefined; state(): { frame: number | null; inWorker: boolean; labelIds: string[]; regions: { partId: string; anchor: { x: number; y: number }; inSector: boolean }[] } };
  scene: { renderNow(): void; pick(x: number, y: number): string | undefined; stats(): { drawCalls: number; triangles: number } | null; element: HTMLElement };
}
type W = { __echoview: Hook };

async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`./${query}`);
  await expect(page.locator('#view-main canvas').first()).toBeVisible();
  return errors;
}
const ready = (page: Page) => page.evaluate(() => (window as unknown as W).__echoview.beat.ready());
const quantile = (xs: readonly number[], p: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))]!;

test('a condition in the address does nothing without ?debug', async ({ page }) => {
  const errors = await open(page, '?condition=pericardial-effusion-large');
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => '__echoview' in window)).toBe(false);
  // the release notes, which may speak of it, aside
  await expect(page.locator(':text-matches("fluid|effusion", "i"):not(#notes *)')).toHaveCount(0);
  expect(errors).toEqual([]);

  // the names in the image are drawn, not text: held still, the picture is the normal heart's, which the condition would change
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const still = async (query: string): Promise<string> => {
    await open(page, query);
    await expect(page.locator('#view-main .look-canvas')).toBeVisible();
    let shot = '';
    await expect(async () => {
      const was = shot;
      shot = (await page.locator('#view-main').screenshot()).toString('base64');
      expect(shot === was).toBe(true);
    }).toPass({ intervals: [300], timeout: 10_000 });
    return shot;
  };
  const normal = await still('');
  expect((await still('?condition=pericardial-effusion-large')) === normal).toBe(true);
  await open(page, '?debug&condition=pericardial-effusion-large');
  await ready(page);
  expect((await page.locator('#view-main').screenshot()).toString('base64') === normal).toBe(false);
});

for (const [id, part, name, view] of [
  ['pericardial-effusion-large', 'pericardial-fluid', 'Pericardial fluid', 'plax'],
  ['pleural-effusion-left', 'pleural-fluid-left', 'Left pleural fluid', 'plax'],
  ['pleural-effusion-right', 'pleural-fluid-right', 'Right pleural fluid', 'subcostal-4c'],
] as const) {
  test(`${name}: labelled, and named on a tap, in the echo image and in 3D`, async ({ page }) => {
    const errors = await open(page, `?debug&condition=${id}`);
    await page.evaluate((v) => (window as unknown as W).__echoview.controls.setPreset(v), view);
    await ready(page);
    const caption = page.locator('#highlight-name');
    const main = page.locator('#view-main');

    const echoAt = await page.evaluate((part) => {
      const { echo, mainContent, swap } = (window as unknown as W).__echoview;
      if (mainContent() !== 'echo') swap();
      echo.renderNow();
      const s = echo.state();
      const r = s.regions.find((x) => x.partId === part);
      return r && { ...r.anchor, inSector: r.inSector, labelled: s.labelIds.includes(part) };
    }, part);
    expect(echoAt).toMatchObject({ inSector: true, labelled: true });
    let box = (await main.boundingBox())!;
    await page.mouse.click(box.x + echoAt!.x, box.y + echoAt!.y);
    await expect(caption).toHaveText(name);
    expect(await page.evaluate(() => (window as unknown as W).__echoview.highlight())).toBe(part);
    await page.mouse.click(box.x + echoAt!.x, box.y + echoAt!.y);
    await expect(page.locator('#highlight-caption')).toBeHidden();

    await page.evaluate(() => (window as unknown as W).__echoview.swap());
    box = (await main.boundingBox())!;
    const at = await page.evaluate(({ part, w, h }) => {
      const { scene } = (window as unknown as W).__echoview;
      scene.renderNow();
      // a spot well inside what shows of it, clear of the buttons and the inset round the edge
      for (let y = 60; y < h - 60; y += 6) for (let x = 40; x < w - 40; x += 6) {
        if ([[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]].every(([a, b]) => scene.pick(x + a!, y + b!) === part) && document.elementFromPoint(x + scene.element.getBoundingClientRect().left, y + scene.element.getBoundingClientRect().top)?.closest('#view-main')) return { x, y };
      }
      return null;
    }, { part, w: box.width, h: box.height });
    expect(at).not.toBeNull();
    await page.mouse.click(box.x + at!.x, box.y + at!.y);
    await expect(caption).toHaveText(name);
    // and the name stays with it while the heart beats
    await page.waitForTimeout(400);
    await expect(caption).toHaveText(name);
    expect(errors).toEqual([]);
  });
}

// the largest effusion stands for the others; every heart that moves differently is measured
const BENCH = NAMED_CONDITIONS.map((c) => c.id).filter((id) => id !== 'normal' && (id === 'pericardial-effusion-large' || !id.includes('effusion')));

for (const id of BENCH) test(`${id} keeps the motion, triangle and draw-call budgets under 4x CPU throttle`, async ({ page }, info) => {
  await page.addInitScript(() => {
    // only the builder's worker: the scan look keeps its own, as on a phone (and in tests/scene/motion.spec.ts)
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (!String(url).includes('look.worker')) throw new Error('no worker for the builder');
        super(url, options);
      }
    };
  });
  // as K1 measures it (tests/scene/motion.spec.ts): the app has started, then the page is slowed and the loop built from nothing
  const errors = await open(page, '?debug');
  await page.evaluate(() => (window as unknown as W).__echoview.echo.settled());
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const figures = await page.evaluate(async (id) => {
    const hook = (window as unknown as W).__echoview;
    const app = { ...hook, beat: hook.beatWith(id) };
    app.beat.start();
    await app.beat.ready();
    const next = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
    const f = app.beat.figures();
    const frame: number[] = [];
    let calls = 0;
    let triangles = 0;
    for (let i = 0; i < f.loopFrames; i++) {
      await next();
      const t0 = performance.now();
      app.beat.show(i);
      app.echo.renderNow();
      app.scene.renderNow();
      frame.push(performance.now() - t0);
      calls = Math.max(calls, app.scene.stats()?.drawCalls ?? 0);
      triangles = Math.max(triangles, app.scene.stats()?.triangles ?? 0);
    }
    app.controls.setPreset('a4c');
    await app.beat.ready();
    return { ...f, frame, calls, triangles, nextPoseMs: app.beat.figures().echoLoopMs, inWorker: app.echo.state().inWorker };
  }, id);
  const { frame, ...rest } = figures;
  const shown = { ...rest, frameMs: { median: quantile(frame, 0.5), p90: quantile(frame, 0.9) } };
  console.log('condition bench', id, JSON.stringify(shown));
  await info.attach(`${id}-bench.json`, { body: JSON.stringify(shown, null, 2), contentType: 'application/json' });
  expect(figures.inWorker).toBe(false);
  expect(figures.phases).toBe(BUDGET.phases);
  expect(figures.echoFrames).toBe(figures.loopFrames);
  expect(figures.sceneFrames).toBe(figures.loopFrames);
  expect(Math.max(figures.echoLoopMs, figures.meshLoopMs)).toBeLessThanOrEqual(BUDGET.firstLoopMs);
  expect(figures.nextPoseMs).toBeLessThanOrEqual(BUDGET.nextPoseLoopMs);
  expect(quantile(frame, 0.5)).toBeLessThanOrEqual(BUDGET.frameMs);
  expect(quantile(frame, 0.9)).toBeLessThanOrEqual(BUDGET.frameMs * 1.5);
  expect(figures.calls).toBeGreaterThan(0);
  expect(figures.calls).toBeLessThanOrEqual(BUDGET.drawCalls);
  expect(figures.triangles).toBeLessThanOrEqual(BUDGET.triangles);
  expect(figures.bytes.echo + figures.bytes.scene + figures.bytes.builder).toBeLessThanOrEqual(BUDGET.memoryBytes);
  expect(errors).toEqual([]);
});
