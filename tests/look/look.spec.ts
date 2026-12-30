import { expect, test, type Page } from '@playwright/test';
import { rotatePose, tiltPose, type ProbePose } from '../../src/core';
import { VIEW_IDS, viewPreset, type ViewId } from '../../src/views';

/**
 * The ultrasound look in the browser (plan v2, step R3), at 390x844: on every
 * preset it lies exactly over the plain image and changes nothing that is
 * tapped, labelled or read; it follows the probe; and the plain image comes
 * back with the toggle, without WebGL 2 and when the context is lost. Its
 * frame budget is part of the echo benchmark (tests/slice/echo.spec.ts).
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

interface EchoState {
  look: boolean;
  labels: number;
  labelIds: string[];
  frames: number;
  slices: number;
  regions: { partId: string; anchor: { x: number; y: number }; inSector: boolean }[];
}
interface Hook {
  swap(): void;
  scene: { setPose(pose: ProbePose): void };
  echo: {
    element: HTMLCanvasElement;
    under: HTMLCanvasElement;
    renderNow(): void;
    settled(): Promise<void>;
    state(): EchoState;
    pick(x: number, y: number): { partId: string } | undefined;
    setOptions(o: { labels?: boolean; colour?: boolean; look?: boolean }): void;
  };
}
type W = Window & { __echoview: Hook };

async function open(page: Page, look = true): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('./?debug');
  await expect.poll(() => state(page).then((s) => s.frames)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__echoview.echo.element.width)).toBe(780);
  if (look) await expect.poll(() => state(page).then((s) => s.look)).toBe(true);
  return errors;
}
const state = (page: Page): Promise<EchoState> => page.evaluate(() => (window as unknown as W).__echoview.echo.state());

async function show(page: Page, pose: ProbePose, look = true): Promise<void> {
  await page.evaluate(async (pose) => {
    const app = (window as unknown as W).__echoview;
    app.scene.setPose(pose);
    await app.echo.settled();
    app.echo.renderNow();
  }, pose);
  await expect.poll(async () => (await state(page)).look).toBe(look);
}

/**
 * The plain image and the look of the slice on screen, blurred alike and
 * compared: how well they agree (correlation) when the look is moved by each
 * offset, CSS px. Also what taps pick over the whole image, and the labels, both ways.
 */
async function compare(page: Page): Promise<{ best: { dx: number; dy: number; c: number }; here: number; picks: string[][]; labels: string[][] }> {
  return page.evaluate(async () => {
    const { echo } = (window as unknown as W).__echoview;
    const w = echo.element.clientWidth;
    const h = echo.element.clientHeight;
    const show = async (o: { labels: boolean; colour: boolean; look: boolean }): Promise<void> => {
      echo.setOptions(o);
      echo.renderNow();
      for (let i = 0; i < 300 && echo.state().look !== o.look; i++) await new Promise((r) => requestAnimationFrame(r));
      if (echo.state().look !== o.look) throw new Error(`look is ${o.look ? 'not ' : ''}shown`);
      // the worker's picture reaches this canvas a frame later; under load, a few
      await new Promise((r) => setTimeout(r, 150));
    };
    const image = async (look: boolean): Promise<Float64Array> => {
      await show({ labels: false, colour: false, look });
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d')!;
      if (look) g.drawImage(echo.under, 0, 0, w, echo.under.clientHeight);
      else g.drawImage(echo.element, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      let f = Float64Array.from({ length: w * h }, (_, i) => d[4 * i]!);
      for (let pass = 0; pass < 2; pass++) {
        const n = new Float64Array(w * h);
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            let s = 0;
            for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) s += f[(y + v) * w + x + u]!;
            n[y * w + x] = s / 9;
          }
        }
        f = n;
      }
      return f;
    };
    const picks: string[][] = [];
    const labels: string[][] = [];
    const both: Float64Array[] = [];
    for (const on of [false, true]) {
      both.push(await image(on));
      await show({ labels: true, colour: false, look: on });
      labels.push(echo.state().labelIds);
      const p: string[] = [];
      for (let y = 4; y < h; y += 9) for (let x = 4; x < w; x += 9) p.push(echo.pick(x, y)?.partId ?? '-');
      picks.push(p);
    }
    const [plain, look] = both as [Float64Array, Float64Array];
    // inside the sector only: its outline is the same in both and would hide a shift of the anatomy
    const inside: number[] = [];
    for (let y = 40; y < 270; y++) {
      for (let x = 12; x < w - 12; x++) if (echo.pick(x - 9, y - 9) && echo.pick(x + 9, y - 9) && echo.pick(x, y + 12)) inside.push(y * w + x);
    }
    const agree = (dx: number, dy: number): number => {
      let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (const i of inside) {
        const a = plain[i]!;
        const b = look[i + dy * w + dx]!;
        sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
      }
      const n = inside.length;
      return (n * sab - sa * sb) / Math.sqrt((n * saa - sa * sa) * (n * sbb - sb * sb));
    };
    let best = { dx: 0, dy: 0, c: -1 };
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        const c = agree(dx, dy);
        if (c > best.c) best = { dx, dy, c };
      }
    }
    return { best, here: agree(0, 0), picks, labels };
  });
}

for (const id of VIEW_IDS as readonly ViewId[]) {
  test(`${id}: the look lies on the plain image, and taps and labels are the same`, async ({ page }) => {
    const errors = await open(page);
    await show(page, viewPreset(id).pose);
    const r = await compare(page);
    expect(r.here).toBeGreaterThan(0.3);
    expect(Math.abs(r.best.dx), JSON.stringify(r.best)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.best.dy), JSON.stringify(r.best)).toBeLessThanOrEqual(1);
    expect(new Set(r.picks[0]).size).toBeGreaterThan(4);
    expect(r.picks[1]).toEqual(r.picks[0]);
    expect(r.labels[0]!.length).toBeGreaterThan(1);
    expect(r.labels[1]).toEqual(r.labels[0]);
    expect(errors).toEqual([]);
  });
}

test('the look follows the probe: each pose shows its own anatomy, never the one before', async ({ page }) => {
  const errors = await open(page);
  for (let i = 1; i <= 4; i++) {
    await show(page, tiltPose(rotatePose(viewPreset('plax').pose, 20 * i), 4 * i));
    const r = await compare(page);
    expect(r.here).toBeGreaterThan(0.3);
    expect(Math.hypot(r.best.dx, r.best.dy), JSON.stringify(r.best)).toBeLessThanOrEqual(1.5);
  }
  expect(errors).toEqual([]);
});

test('it is on at the start, and the Scan look toggle brings the plain image back', async ({ page }) => {
  const errors = await open(page);
  const under = page.locator('#view-main .look-canvas');
  const row = page.locator('[data-row="look"]');
  expect((await state(page)).look).toBe(true);
  await expect(under).toBeVisible();
  await expect(row.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  const withLook = await page.locator('#view-main canvas[data-content="echo"]').screenshot();
  await row.getByRole('radio', { name: 'Off' }).tap();
  await expect.poll(async () => (await state(page)).look).toBe(false);
  await expect(under).toBeHidden();
  expect((await page.locator('#view-main canvas[data-content="echo"]').screenshot()).equals(withLook)).toBe(false);
  await row.getByRole('radio', { name: 'On' }).tap();
  await expect.poll(async () => (await state(page)).look).toBe(true);
  await expect(under).toBeVisible();
  // the same picture as before the round trip
  expect((await page.locator('#view-main canvas[data-content="echo"]').screenshot()).equals(withLook)).toBe(true);
  expect(errors).toEqual([]);
});

test('taps go through to the echo image, and the look moves with it into the inset', async ({ page }) => {
  const errors = await open(page);
  await show(page, viewPreset('a4c').pose);
  const lv = (await state(page)).regions.find((r) => r.partId === 'lv-cavity')!.anchor;
  const box = (await page.locator('#view-main canvas[data-content="echo"]').boundingBox())!;
  await page.touchscreen.tap(box.x + lv.x, box.y + lv.y);
  await expect(page.locator('#highlight-name')).toHaveText('Left ventricle');
  await page.evaluate(() => (window as unknown as W).__echoview.swap());
  await expect(page.locator('#view-inset .look-canvas')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => {
      const { echo } = (window as unknown as W).__echoview;
      const inset = document.getElementById('view-inset')!;
      return echo.state().look && echo.under.clientWidth === inset.clientWidth && echo.under.clientHeight <= inset.clientHeight;
    }))
    .toBe(true);
  expect((await state(page)).look).toBe(true);
  expect(errors).toEqual([]);
});

/** Whether the plain image is painted: the middle of the sector is not clear. */
const plainPainted = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const { echo } = (window as unknown as W).__echoview;
    return echo.element.getContext('2d')!.getImageData(390, 250, 1, 1).data[3] === 255;
  });

for (const [name, setUp] of [
  [
    'without WebGL 2',
    (page: Page) =>
      page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
          apply: (get, canvas: HTMLCanvasElement, a) => (canvas.classList.contains('look-canvas') ? null : Reflect.apply(get, canvas, a)),
        });
        OffscreenCanvas.prototype.getContext = (() => null) as typeof OffscreenCanvas.prototype.getContext;
      }),
  ],
  [
    'when its worker cannot start',
    (page: Page) => page.route('**/look.worker*', (r) => r.abort()),
  ],
] as const) {
  test(`${name} the plain image is shown and everything else works`, async ({ page }) => {
    await setUp(page);
    const errors = await open(page, false);
    await expect.poll(() => plainPainted(page)).toBe(true);
    const s = await state(page);
    expect(s.look).toBe(false);
    expect(s.labels).toBeGreaterThan(2);
    await expect(page.locator('.look-canvas')).toBeHidden();
    await show(page, viewPreset('a4c').pose, false);
    expect(await plainPainted(page)).toBe(true);
    // the only complaint is that the look is off
    expect(errors.filter((e) => !/ultrasound look is off|ERR_FAILED/.test(e))).toEqual([]);
  });
}

test('until the first picture is ready the plain image is shown, not an empty sector', async ({ page }) => {
  let go = (): void => {};
  const held = new Promise<void>((r) => (go = r));
  await page.route('**/look.worker*', async (r) => {
    await held;
    await r.continue();
  });
  const errors = await open(page, false);
  await expect.poll(() => plainPainted(page)).toBe(true);
  expect((await state(page)).look).toBe(false);
  go();
  await expect.poll(async () => (await state(page)).look).toBe(true);
  expect(await plainPainted(page)).toBe(false);
  await expect(page.locator('#view-main .look-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('where a worker cannot draw, the page draws the look itself', async ({ page }) => {
  await page.addInitScript(() => {
    delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen;
  });
  const errors = await open(page);
  expect(page.workers().filter((w) => w.url().includes('look.worker'))).toHaveLength(0);
  await show(page, viewPreset('a4c').pose);
  await expect(page.locator('#view-main .look-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a lost WebGL context falls back to the plain image; a restored one brings the look back', async ({ page }) => {
  const errors = await open(page);
  expect(await plainPainted(page)).toBe(false);
  type LookWorker = { lookCanvas: OffscreenCanvas; ext: WEBGL_lose_context };
  const worker = page.workers().find((w) => w.url().includes('look.worker'))!;
  await worker.evaluate(() => {
    const w = self as unknown as LookWorker;
    w.ext = w.lookCanvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    w.ext.loseContext();
  });
  await expect.poll(() => plainPainted(page)).toBe(true);
  await expect(page.locator('.look-canvas')).toBeHidden();
  // still works while it is gone
  await show(page, viewPreset('a4c').pose, false);
  expect(await plainPainted(page)).toBe(true);
  await worker.evaluate(() => (self as unknown as LookWorker).ext.restoreContext());
  await expect.poll(async () => (await state(page)).look).toBe(true);
  const r = await compare(page);
  expect(r.here).toBeGreaterThan(0.3);
  expect(errors).toEqual([]);
});
