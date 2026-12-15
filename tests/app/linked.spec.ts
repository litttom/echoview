import { expect, test, type Page } from '@playwright/test';
import type { ProbePose } from '../../src/core';
import { VIEW_BUTTON_TEXT } from '../../src/app/linking';
import { VIEW_IDS, viewPreset } from '../../src/views';

/**
 * Step M1 (join) in the browser at 390x844: every preset in the top View row
 * shows a linked 3D + 2D pair, a tap on a structure in either view highlights
 * it in both, the Labels and Color toggles act on both views, and the
 * "not for clinical use" notice is on screen.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

interface Hook {
  swap(): void;
  mainContent(): string;
  highlight(): string | null;
  controls: { state(): { home: { id: string } } };
  scene: {
    element: HTMLElement;
    renderNow(): void;
    shownLabels(): string[];
    content: { pose(): ProbePose; highlight(): string | null; colour(): boolean } | null;
  };
  echo: {
    element: HTMLCanvasElement;
    renderNow(): void;
    settled(): Promise<void>;
    state(): {
      pose: ProbePose | null;
      regions: { partId: string; anchor: { x: number; y: number }; inSector: boolean }[];
      labels: number;
      labelIds: string[];
      highlight: string | null;
    };
  };
}
type EchoState = ReturnType<Hook['echo']['state']>;

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?debug');
  await expect(page.locator('#controls')).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { __echoview?: Hook }).__echoview));
  await settle(page);
  return errors;
}

/** Wait for the newest slice, paint both views now, and read the echo state. */
async function settle(page: Page): Promise<EchoState> {
  return page.evaluate(async () => {
    const h = (window as unknown as { __echoview: Hook }).__echoview;
    await h.echo.settled();
    h.echo.renderNow();
    h.scene.renderNow();
    return h.echo.state();
  });
}

const hook = <T>(page: Page, f: (h: Hook) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__echoview)`) as Promise<T>;

const plain = (p: ProbePose): unknown => JSON.parse(JSON.stringify(p));

async function tapInView(page: Page, slot: '#view-main', x: number, y: number): Promise<void> {
  const b = (await page.locator(slot).boundingBox())!;
  await page.touchscreen.tap(b.x + x, b.y + y);
}

test('the View row lists all 12 presets in two rows of six, inside the toggles, tappable', async ({ page }) => {
  const errors = await open(page);
  const buttons = page.locator('[data-row="view"] button');
  await expect(buttons).toHaveCount(12);
  const ys = new Set<number>();
  for (let n = 0; n < 12; n++) {
    const b = (await buttons.nth(n).boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(40);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    ys.add(Math.round(b.y));
  }
  expect(ys.size).toBe(2);
  await expect(buttons.first()).toHaveAttribute('aria-checked', 'true'); // starts on PLAX
  expect(errors).toEqual([]);
});

for (const id of VIEW_IDS) {
  test(`View ${VIEW_BUTTON_TEXT[id]}: the 3D scene and the echo image show the same preset pose and its structures`, async ({
    page,
  }) => {
    const errors = await open(page);
    const preset = viewPreset(id);
    const btn = page.locator(`[data-row="view"] button[data-preset="${id}"]`);
    await btn.tap();
    await expect(btn).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-row="view"] button[aria-checked="true"]')).toHaveCount(1);
    const echo = await settle(page);
    const linked = await hook(page, (h) => ({ home: h.controls.state().home.id, scene: h.scene.content!.pose() }));
    expect(linked.home).toBe(id);
    // one pose drives both views; it is the preset's (to rounding: the controls rebuild it from angles)
    expect(plain(echo.pose!)).toEqual(plain(linked.scene));
    for (const k of ['position', 'beam', 'marker'] as const) {
      linked.scene[k].forEach((v, i) => expect(v).toBeCloseTo(preset.pose[k][i]!, 9));
    }
    const cut = new Set(echo.regions.map((r) => r.partId));
    for (const part of preset.expected) expect(cut, `${id} shows ${part}`).toContain(part);
    expect(echo.labels).toBeGreaterThan(0);
    // the nearest-view readout names the same view
    await expect(page.locator('#nearest-view')).toHaveText(preset.short);
    expect(errors).toEqual([]);
  });
}

test('moving the probe off a preset clears the View row; a window button selects its home view', async ({ page }) => {
  const errors = await open(page);
  await page.locator('button.step').last().tap(); // angle +5°
  await expect(page.locator('[data-row="view"] button[aria-checked="true"]')).toHaveCount(0);
  await page.locator('[data-row="view"] button[data-preset="a4c"]').tap();
  await expect(page.locator('[data-row="view"] button[data-preset="a4c"]')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('a tap on a structure in the echo image highlights it in both views; a second tap clears it', async ({ page }) => {
  const errors = await open(page);
  const echo = await settle(page);
  const lv = echo.regions.find((r) => r.partId === 'lv-cavity' && r.inSector)!;
  expect(lv).toBeTruthy();
  await tapInView(page, '#view-main', lv.anchor.x, lv.anchor.y);
  await expect(page.locator('#highlight-caption')).toBeVisible();
  await expect(page.locator('#highlight-name')).toHaveText('Left ventricle');
  let s = await settle(page);
  expect(s.highlight).toBe('lv-cavity');
  expect(s.labelIds[0]).toBe('lv-cavity');
  expect(await hook(page, (h) => [h.highlight(), h.scene.content!.highlight()])).toEqual(['lv-cavity', 'lv-cavity']);
  // the inset names only the highlighted part
  expect(await hook(page, (h) => h.scene.shownLabels())).toEqual(['lv-cavity']);

  await tapInView(page, '#view-main', lv.anchor.x, lv.anchor.y);
  await expect(page.locator('#highlight-caption')).toBeHidden();
  s = await settle(page);
  expect(s.highlight).toBeNull();
  expect(await hook(page, (h) => h.scene.content!.highlight())).toBeNull();
  expect(errors).toEqual([]);
});

test('with the 3D scene in the main view a tap highlights the part under the finger in both views', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#view-inset').tap(); // swap
  await expect.poll(() => hook(page, (h) => h.mainContent())).toBe('scene');
  await settle(page);
  // the main 3D view names the same structures as the echo image
  const both = await hook(page, (h) => ({
    echo: h.echo.state().regions.filter((r) => r.inSector).map((r) => r.partId),
    drawn: h.echo.state().labelIds,
    scene: h.scene.shownLabels(),
  }));
  // the same structures as the echo image labels; the large main view fits at least as many as the inset echo
  expect(both.scene.length).toBeGreaterThan(0);
  expect(both.scene.length).toBeGreaterThanOrEqual(both.drawn.length);
  for (const id of both.scene) expect(both.echo).toContain(id);

  const b = (await page.locator('#view-main').boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.locator('#highlight-caption')).toBeVisible();
  const picked = await hook(page, (h) => h.highlight());
  expect(picked).toBeTruthy();
  expect(picked).not.toBe('chest');
  const s = await settle(page);
  expect(s.highlight).toBe(picked);
  expect(await hook(page, (h) => h.scene.content!.highlight())).toBe(picked);
  expect(await hook(page, (h) => h.scene.shownLabels())).toContain(picked);
  expect(errors).toEqual([]);
});

test('Labels and Color toggles act on both views', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#view-inset').tap(); // 3D scene in the main view shows its labels
  await settle(page);
  expect((await hook(page, (h) => h.scene.shownLabels())).length).toBeGreaterThan(0);
  await page.locator('[data-row="labels"] button[data-value="Off"]').tap();
  let s = await settle(page);
  expect(s.labels).toBe(0);
  expect(await hook(page, (h) => h.scene.shownLabels())).toEqual([]);
  await page.locator('[data-row="labels"] button[data-value="On"]').tap();
  s = await settle(page);
  expect(s.labels).toBeGreaterThan(0);

  const before = await page.locator('#view-inset canvas[data-content="echo"]').screenshot();
  await page.locator('[data-row="color"] button[data-value="Off"]').tap();
  await settle(page);
  expect(await hook(page, (h) => h.scene.content!.colour())).toBe(false);
  expect((await page.locator('#view-inset canvas[data-content="echo"]').screenshot()).equals(before)).toBe(false);
  await page.locator('[data-row="color"] button[data-value="On"]').tap();
  await settle(page);
  expect(await hook(page, (h) => h.scene.content!.colour())).toBe(true);
  expect(errors).toEqual([]);
});

test('the "educational aid, not for clinical use" notice is on screen at 390x844', async ({ page }) => {
  const errors = await open(page);
  const d = page.locator('#disclaimer');
  await expect(d).toBeVisible();
  await expect(d).toContainText(/Educational aid/i);
  await expect(d).toContainText(/not for clinical use/i);
  const b = (await d.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(844);
  expect(errors).toEqual([]);
});
