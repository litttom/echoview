import { expect, test, type Page } from '@playwright/test';

// B4 probe controls at the phone viewport (plan §2: 390x844), against the B1 gesture map:
// the controls panel takes taps on buttons and drags only on its two sliders.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

const W = 390;
const H = 844;

type V3 = [number, number, number];
interface Pose { position: V3; beam: V3; marker: V3 }

async function box(page: Page, selector: string) {
  const b = await page.locator(selector).boundingBox();
  if (!b) throw new Error(`${selector} not rendered`);
  return b;
}

/** The controls' pose and the pose the 3D scene shows (B2's `content.pose()`). */
async function poses(page: Page): Promise<{ controls: Pose; scene: Pose | null }> {
  return page.evaluate(() => {
    const s = (window as unknown as {
      __echoview: { controls: { pose(): Pose }; scene: { content: { pose(): Pose } | null } };
    }).__echoview;
    const plain = (p: Pose): Pose => ({ position: [...p.position], beam: [...p.beam], marker: [...p.marker] } as Pose);
    return { controls: plain(s.controls.pose()), scene: s.scene.content ? plain(s.scene.content.pose()) : null };
  });
}

/** A one-finger drag with real touch events (CDP), as a phone would send it. */
async function touchDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

const deg = async (page: Page, id: string): Promise<number> =>
  Number(((await page.locator(`#${id}`).textContent()) ?? '').replace('°', ''));

function expectClose(a: readonly number[], b: readonly number[], eps = 1e-6): void {
  for (let i = 0; i < 3; i++) expect(Math.abs((a[i] as number) - (b[i] as number))).toBeLessThan(eps);
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?debug');
  await expect(page.locator('#controls')).toBeVisible();
  await expect(page.locator('#nearest-view')).toHaveText('PLAX');
  expect(errors).toEqual([]);
});

test('the controls fit 390x844: every control inside the panel, tap targets at least 44 px', async ({ page }) => {
  const size = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    sh: document.documentElement.scrollHeight,
  }));
  expect(size.sw).toBeLessThanOrEqual(W);
  expect(size.sh).toBeLessThanOrEqual(H);
  const c = await box(page, '#controls');
  expect(c.y + c.height).toBeLessThanOrEqual(H + 0.5);
  expect((await box(page, '#view-main')).height).toBeGreaterThan(H * 0.45);
  const controls = page.locator('#controls button, #controls input');
  expect(await controls.count()).toBe(4 + 2 + 2);
  for (let n = 0; n < (await controls.count()); n++) {
    const b = await controls.nth(n).boundingBox();
    if (!b) throw new Error(`control ${n} not rendered`);
    expect(b.x).toBeGreaterThanOrEqual(c.x - 0.5);
    expect(b.x + b.width).toBeLessThanOrEqual(c.x + c.width + 0.5);
    expect(b.y).toBeGreaterThanOrEqual(c.y - 0.5);
    expect(b.y + b.height).toBeLessThanOrEqual(c.y + c.height + 0.5);
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
  }
  for (const id of ['readout-rotation', 'readout-tilt', 'readout-rock']) {
    const b = await box(page, `#${id}`);
    expect(b.x + b.width, id).toBeLessThanOrEqual(c.x + c.width);
  }
});

test('the scene starts at the PLAX pose of the controls', async ({ page }) => {
  const p = await poses(page);
  expect(p.scene).not.toBeNull();
  expectClose(p.scene!.beam, p.controls.beam);
  expectClose(p.scene!.marker, p.controls.marker);
  await expect(page.locator('#nearest-off')).toHaveText('on view');
});

test('a horizontal touch drag on the rotation slider turns the marker about the beam, and the scene follows', async ({ page }) => {
  const before = await poses(page);
  const r0 = await deg(page, 'readout-rotation');
  const s = await box(page, '#slider-rotation');
  const y = s.y + s.height / 2;
  const x0 = s.x + s.width * ((r0 + 180) / 360);
  await touchDrag(page, { x: x0, y }, { x: x0 + 60, y });
  const r1 = await deg(page, 'readout-rotation');
  expect(r1).toBeGreaterThan(r0 + 20);
  const after = await poses(page);
  expectClose(after.controls.beam, before.controls.beam, 1e-9);
  expectClose(after.controls.position, before.controls.position, 1e-9);
  const dotM = after.controls.marker.reduce((a, v, i) => a + v * (before.controls.marker[i] as number), 0);
  expect(Math.acos(Math.min(1, dotM)) * (180 / Math.PI)).toBeCloseTo(r1 - r0, 0);
  expectClose(after.scene!.marker, after.controls.marker);
  await expect(page.locator('#nearest-off')).not.toHaveText('on view');
});

test('a vertical touch drag on the tilt slider fans the beam; upwards is positive', async ({ page }) => {
  const before = await poses(page);
  const s = await box(page, '#slider-tilt');
  const x = s.x + s.width / 2;
  const yMid = s.y + s.height / 2;
  await touchDrag(page, { x, y: yMid }, { x, y: yMid - 30 });
  const t = await deg(page, 'readout-tilt');
  expect(t).toBeGreaterThan(5);
  const after = await poses(page);
  const dotB = after.controls.beam.reduce((a, v, i) => a + v * (before.controls.beam[i] as number), 0);
  expect(Math.acos(Math.min(1, dotB)) * (180 / Math.PI)).toBeCloseTo(t, 0);
  expectClose(after.controls.position, before.controls.position, 1e-9);
  expectClose(after.scene!.beam, after.controls.beam);
  await expect(page.locator('#nearest-off')).toHaveText(`${t}° off`);
});

test('angle buttons rock the beam in steps of 5°', async ({ page }) => {
  await page.locator('#rock-plus').tap();
  await page.locator('#rock-plus').tap();
  await expect(page.locator('#readout-rock')).toHaveText('10°');
  await expect(page.locator('#nearest-off')).toHaveText('10° off');
  await page.locator('#rock-minus').tap();
  await expect(page.locator('#readout-rock')).toHaveText('5°');
});

test('window buttons slide the probe between windows; the readouts follow', async ({ page }) => {
  const expected: Record<string, string> = { apical: 'A4C', subcostal: 'Subcostal 4C', suprasternal: 'Suprasternal', parasternal: 'PLAX' };
  let last = (await poses(page)).controls.position;
  for (const [w, name] of Object.entries(expected)) {
    const b = page.locator(`#controls [data-window="${w}"]`);
    await b.tap();
    await expect(b).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#readout-tilt')).toHaveText('0°');
    await expect(page.locator('#readout-rock')).toHaveText('0°');
    await expect(page.locator('#nearest-off')).toHaveText('on view');
    const shortName = await page.locator('#nearest-view').textContent();
    expect(shortName, w).toBe(name);
    const p = await poses(page);
    expectClose(p.scene!.position, p.controls.position);
    const moved = Math.hypot(...p.controls.position.map((v, i) => v - (last[i] as number)));
    expect(moved, w).toBeGreaterThan(20);
    last = p.controls.position;
  }
});

test('a drag elsewhere in the controls panel moves nothing (sliders only)', async ({ page }) => {
  const before = await poses(page);
  const r = await box(page, '.readouts');
  await touchDrag(page, { x: r.x + 20, y: r.y + r.height / 2 }, { x: r.x + 140, y: r.y + r.height / 2 - 30 });
  const after = await poses(page);
  expect(after).toEqual(before);
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
});
