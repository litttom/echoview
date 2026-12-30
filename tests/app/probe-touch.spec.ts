import { expect, test, type CDPSession, type Page } from '@playwright/test';

// H1: the probe is moved by touch in the 3D view, with real touch events at 390x844.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

type V3 = [number, number, number];
interface Pose { position: V3; beam: V3; marker: V3 }
interface P { x: number; y: number }
interface State { window: string; home: { id: string; short: string }; rotationDeg: number; tiltDeg: number; rockDeg: number }
interface Hook {
  mainContent(): string;
  scene: {
    element: HTMLElement;
    content: { pose(): Pose };
    camera(): { project(p: V3): P; ray(x: number, y: number): { origin: V3 } } | null;
    renderNow(): void;
    orbit(dx: number, dy: number): void;
  };
  echo: { settled(): Promise<void>; state(): { pose: Pose | null }; renderNow(): void };
  controls: { pose(): Pose; state(): State };
  probeTouch: { layout(): { face: P; tail: P; turn: P | null; tilt: P | null } | null };
}

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?debug');
  await expect(page.locator('#nearest-view')).toHaveText('PLAX');
});
test.afterEach(() => expect(errors).toEqual([]));

/** Everything that shows the pose, read together once the echo image has caught up. */
async function read(page: Page) {
  return page.evaluate(async () => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    await app.echo.settled();
    app.scene.renderNow();
    const text = (id: string): string => document.getElementById(id)!.textContent ?? '';
    const value = (id: string): number => Number((document.getElementById(id) as HTMLInputElement).value);
    const cam = app.scene.camera()!;
    const o = app.scene.element.getBoundingClientRect();
    const onPage = (p: P | null | undefined): P | null => (p ? { x: p.x + o.left, y: p.y + o.top } : null);
    const l = app.probeTouch.layout();
    const s = app.controls.state();
    return {
      pose: app.controls.pose(),
      scene: app.scene.content.pose(),
      echo: app.echo.state().pose,
      state: { window: s.window, home: s.home.id, homeShort: s.home.short, rotation: s.rotationDeg, tilt: s.tiltDeg, rock: s.rockDeg },
      readouts: { rotation: parseInt(text('readout-rotation')), tilt: parseInt(text('readout-tilt')), rock: parseInt(text('readout-rock')) },
      sliders: { rotation: value('slider-rotation'), tilt: value('slider-tilt') },
      nearest: text('nearest-view'),
      window: document.querySelector('[data-window][aria-checked="true"]')?.getAttribute('data-window'),
      eye: cam.ray(10, 10).origin,
      face: onPage(cam.project(app.controls.pose().position))!,
      handles: l && { face: onPage(l.face)!, tail: onPage(l.tail)!, turn: onPage(l.turn)!, tilt: onPage(l.tilt)! },
    };
  });
}
type Reading = Awaited<ReturnType<typeof read>>;

/** Echo image, 3D scene, sliders, readouts and buttons all say what the probe does. */
function expectAgreement(r: Reading): void {
  expect(r.scene).toEqual(r.pose);
  expect(r.echo).toEqual(r.pose);
  for (const k of ['rotation', 'tilt', 'rock'] as const) expect(r.readouts[k], k).toBe(Math.round(r.state[k]) + 0);
  expect(r.sliders).toEqual({ rotation: r.readouts.rotation, tilt: r.readouts.tilt });
  expect(r.window).toBe(r.state.window);
}
/** After touch the numbers are also measured from the view named as the nearest. */
function expectAgreementAfterTouch(r: Reading): void {
  expectAgreement(r);
  expect(r.nearest).toBe(r.state.homeShort);
}

async function touch(page: Page, run: (send: (type: string, ...at: P[]) => Promise<unknown>) => Promise<void>) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await run((type, ...at) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: at.map((p, id) => ({ ...p, id })) }));
  await cdp.detach();
}
/** A one-finger drag along the given points. */
const drag = (page: Page, ...path: P[]) =>
  touch(page, async (send) => {
    await send('touchStart', path[0]!);
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1]!, path[i]!];
      for (let k = 1; k <= 10; k++) await send('touchMove', { x: a.x + ((b.x - a.x) * k) / 10, y: a.y + ((b.y - a.y) * k) / 10 });
    }
    await send('touchEnd');
  });

const openScene = async (page: Page): Promise<Reading> => {
  await page.locator('#view-inset').tap();
  await expect(page.locator('#view-area')).toHaveAttribute('data-main', 'scene');
  await expect(page.locator('.probe-touch')).toBeVisible();
  return read(page);
};

const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const size = (v: V3): number => Math.hypot(...v);
const angle = (a: V3, b: V3): number => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * (180 / Math.PI);
const apart = (a: P, b: P): number => Math.hypot(a.x - b.x, a.y - b.y);

test('a first-time user is told the probe can be moved, until it has been', async ({ page }) => {
  await expect(page.locator('#inset-hint')).toBeVisible();
  const r = await openScene(page);
  await expect(page.locator('#inset-hint')).toBeHidden();
  await expect(page.locator('.probe-hint')).toBeVisible();
  for (const name of ['turn', 'tilt'] as const) {
    const b = (await page.locator(`[data-handle="${name}"]`).boundingBox())!;
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    expect(apart({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, r.handles![name])).toBeLessThan(1);
  }
  await drag(page, r.handles!.face, { x: r.handles!.face.x + 30, y: r.handles!.face.y + 30 });
  await expect(page.locator('.probe-hint')).toBeHidden();
  await page.locator('#view-inset').tap();
  await expect(page.locator('#view-area')).toHaveAttribute('data-main', 'echo');
  await expect(page.locator('#inset-hint')).toBeHidden();
  await expect(page.locator('.probe-touch')).toBeHidden();
});

test('dragging the probe slides it over the skin under the finger; the picture stays still and everything follows', async ({ page }) => {
  const a = await openScene(page);
  const start = { x: a.handles!.face.x + 15, y: a.handles!.face.y - 12 }; // off-centre, still on it
  const to = { x: start.x + 75, y: start.y + 85 };
  await drag(page, start, to);
  const b = await read(page);
  expect(size(minus(b.pose.position, a.pose.position))).toBeGreaterThan(80);
  // the face moved with the finger, up to the slop before a touch becomes a drag
  expect(apart({ x: b.face.x - a.face.x, y: b.face.y - a.face.y }, { x: 75, y: 85 })).toBeLessThan(16);
  expect(b.eye).toEqual(a.eye);
  expect(b.window).toBe('apical');
  expectAgreementAfterTouch(b);

  // off the chest and back: it waits at the outline, and comes back to the finger
  await drag(page, b.handles!.face, { x: 385, y: b.handles!.face.y - 40 }, b.handles!.face);
  const c = await read(page);
  expect(apart(c.face, b.face)).toBeLessThan(16);
  expectAgreementAfterTouch(c);
});

test('dragging the Turn handle round the probe turns it about its beam', async ({ page }) => {
  const a = await openScene(page);
  const { face, turn } = a.handles!;
  const at = (deg: number): P => {
    const [x, y, r] = [turn.x - face.x, turn.y - face.y, (deg * Math.PI) / 180];
    return { x: face.x + x * Math.cos(r) - y * Math.sin(r), y: face.y + x * Math.sin(r) + y * Math.cos(r) };
  };
  await drag(page, at(0), at(20), at(40), at(60));
  const b = await read(page);
  expect(size(minus(b.pose.position, a.pose.position))).toBeLessThan(1e-9);
  expect(angle(b.pose.beam, a.pose.beam)).toBeLessThan(1e-3);
  const turned = angle(b.pose.marker, a.pose.marker);
  expect(turned).toBeGreaterThan(45);
  expect(turned).toBeLessThan(62);
  expect(b.eye).toEqual(a.eye);
  expectAgreementAfterTouch(b);
});

test('dragging the Tilt handle leans the probe with the finger, both ways, never into the chest', async ({ page }) => {
  const a = await openScene(page);
  const from = a.handles!.tilt;
  await drag(page, from, { x: from.x + 40, y: from.y });
  const b = await read(page);
  expect(size(minus(b.pose.position, a.pose.position))).toBeLessThan(1e-9);
  expect(angle(b.pose.beam, a.pose.beam)).toBeGreaterThan(8);
  expect(b.handles!.tail.x).toBeGreaterThan(a.handles!.tail.x + 5);
  expectAgreementAfterTouch(b);
  await drag(page, b.handles!.tilt, { x: b.handles!.tilt.x, y: b.handles!.tilt.y + 40 });
  const c = await read(page);
  expect(c.handles!.tail.y).toBeGreaterThan(b.handles!.tail.y + 5);
  expect(c.eye).toEqual(a.eye);
  expectAgreementAfterTouch(c);
  // far past the limit: the handle stays outside the skin (the model's limit is 70° from upright)
  for (let i = 0; i < 2; i++) {
    const h = (await read(page)).handles!.tilt;
    await drag(page, h, { x: h.x, y: 740 });
  }
  const d = await read(page);
  expect(d.pose.beam[1]).toBeGreaterThan(0.1); // still into the body (+y)
  expectAgreementAfterTouch(d);
});

test('a drag anywhere else orbits, a pinch zooms wherever it starts, and neither moves the probe', async ({ page }) => {
  const a = await openScene(page);
  await drag(page, { x: 60, y: 520 }, { x: 130, y: 500 });
  const b = await read(page);
  expect(size(minus(b.eye, a.eye))).toBeGreaterThan(50);
  expect(b.pose).toEqual(a.pose);
  const f = b.handles!.face;
  await touch(page, async (send) => {
    await send('touchStart', f);
    await send('touchStart', f, { x: f.x + 60, y: f.y });
    for (let i = 1; i <= 8; i++) await send('touchMove', f, { x: f.x + 60 + 5 * i, y: f.y });
    await send('touchEnd');
  });
  const c = await read(page);
  expect(size(minus(c.eye, b.eye))).toBeGreaterThan(50);
  expect(c.pose).toEqual(a.pose);
  // seen from the side the probe is still grabbed where it is drawn
  await drag(page, c.handles!.face, { x: c.handles!.face.x, y: c.handles!.face.y + 40 });
  const d = await read(page);
  expect(size(minus(d.pose.position, a.pose.position))).toBeGreaterThan(10);
  expect(d.eye).toEqual(c.eye);
  expectAgreementAfterTouch(d);
});

test('the handles keep clear of the name of a highlighted structure', async ({ page }) => {
  await page.locator('[data-preset="subcostal-ivc"]').tap();
  await openScene(page);
  await page.evaluate(() => (window as unknown as { __echoview: { setHighlight(id: string): void } }).__echoview.setHighlight('papillary-posteromedial'));
  const c = (await page.locator('#highlight-caption').boundingBox())!;
  for (const name of ['turn', 'tilt'] as const) {
    const b = (await page.locator(`[data-handle="${name}"]`).boundingBox())!;
    const over = b.x < c.x + c.width && b.x + b.width > c.x && b.y < c.y + c.height && b.y + b.height > c.y;
    expect(over, name).toBe(false);
  }
});

test('in the inset a drag on the probe only orbits', async ({ page }) => {
  const a = await read(page);
  expect(a.handles).toBeNull();
  await drag(page, a.face, { x: a.face.x + 30, y: a.face.y - 30 });
  const b = await read(page);
  expect(b.pose).toEqual(a.pose);
  expect(size(minus(b.eye, a.eye))).toBeGreaterThan(20);
});

test('after touch the sliders and buttons go on from where the probe is', async ({ page }) => {
  const a = await openScene(page);
  await drag(page, a.handles!.face, { x: a.handles!.face.x + 35, y: a.handles!.face.y + 45 });
  const b = await read(page);
  const s = (await page.locator('#slider-tilt').boundingBox())!;
  const knob = { x: s.x + s.width / 2, y: s.y + s.height * (0.5 - (b.state.tilt / 120) * 0.9) };
  await drag(page, knob, { x: knob.x, y: knob.y - 25 });
  const c = await read(page);
  expect(c.pose.position).toEqual(b.pose.position);
  expect(angle(c.pose.beam, b.pose.beam)).toBeGreaterThan(8);
  expect(angle(c.pose.beam, b.pose.beam)).toBeLessThan(40);
  expectAgreement(c);
  await page.locator('#rock-plus').tap();
  const d = await read(page);
  expect(d.pose.position).toEqual(b.pose.position);
  expect(angle(d.pose.beam, c.pose.beam)).toBeGreaterThan(3);
  expectAgreement(d);
  await page.locator('[data-preset="a4c"]').tap();
  const e = await read(page);
  expect(e.state).toMatchObject({ home: 'a4c', tilt: 0, rock: 0 });
  expectAgreement(e);
});

test('a slider cannot push the probe into the chest', async ({ page }) => {
  await page.locator('[data-preset="subcostal-4c"]').tap();
  const s = (await page.locator('#slider-tilt').boundingBox())!;
  await drag(page, { x: s.x + s.width / 2, y: s.y + s.height / 2 }, { x: s.x + s.width / 2, y: s.y + 2 });
  const r = await read(page);
  expectAgreement(r);
  expect(r.pose.beam[1]).toBeGreaterThan(0.1);
});

test('in the quiz the probe cannot be moved, and a failed image does not say to move it', async ({ page }) => {
  await page.evaluate(() => {
    // only slice requests are broken; the scan look's worker gets its messages as they are
    const post = Worker.prototype.postMessage as (m: object, transfer: Transferable[]) => void;
    Worker.prototype.postMessage = function (this: Worker, m: object, transfer: Transferable[] = []): void {
      post.call(this, 'plane' in m ? { ...m, plane: null } : m, transfer);
    } as typeof Worker.prototype.postMessage;
  });
  await openScene(page);
  await page.locator('#quiz-open').tap();
  await expect(page.locator('#quiz-feedback')).toContainText('does not count');
  await expect(page.locator('.probe-touch')).toBeHidden();
  const note = page.locator('#echo-failed');
  await expect(note).toBeVisible();
  await expect(note).toHaveText('This image could not be drawn.');
  const image = page.locator('#view-main canvas[data-content="echo"]');
  await expect(image).toBeHidden();
  await expect(page.locator('#view-main .look-canvas')).toBeHidden();
  await page.locator('#quiz-exit').tap();
  await expect(note).toBeHidden();
  await expect(image).toBeVisible();
});

test('sliding, turning and tilting by touch stay within 33 ms of main-thread work under 4x CPU throttle', async ({ page }) => {
  await openScene(page);
  test.setTimeout(120_000); // the software GPU of a headless browser draws slowly; only script time is judged
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const ms = await page.evaluate(async () => {
    const app = (window as unknown as { __echoview: Hook }).__echoview;
    const el = app.scene.element;
    const frames: Record<string, number[]> = {};
    for (const target of ['face', 'turn', 'tilt'] as const) {
      const o = el.getBoundingClientRect();
      const p = app.probeTouch.layout()![target]!;
      const fire = (type: string, x: number, y: number): boolean =>
        el.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', clientX: o.left + x, clientY: o.top + y, bubbles: true }));
      // synthetic pointers cannot be captured
      el.setPointerCapture = () => {};
      fire('pointerdown', p.x, p.y);
      const times: number[] = [];
      for (let i = 1; i <= 45; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const t0 = performance.now();
        fire('pointermove', p.x + 45 * Math.sin(i / 9), p.y + 45 * (1 - Math.cos(i / 9)));
        app.scene.renderNow();
        app.echo.renderNow();
        times.push(performance.now() - t0);
      }
      fire('pointerup', p.x, p.y);
      frames[target] = times.slice(5).sort((a, b) => a - b);
    }
    return frames;
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  for (const [target, t] of Object.entries(ms)) {
    const [median, p90] = [t[Math.floor(t.length / 2)]!, t[Math.floor(t.length * 0.9)]!];
    console.log(`probe touch ${target}: median ${median.toFixed(1)} ms, p90 ${p90.toFixed(1)} ms`);
    expect(median, target).toBeLessThanOrEqual(33);
    expect(p90, target).toBeLessThanOrEqual(33 * 1.5);
  }
});
