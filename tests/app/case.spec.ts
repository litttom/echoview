import { expect, test, type Page } from '@playwright/test';
import { FINDINGS, NAMED_CONDITIONS, namedCondition } from '../../src/pathology';
import { CASE_VIEWS, type CaseViewId } from '../../src/quiz';
import { MOTION_BUDGET as BUDGET } from '../../src/slice/budget';
import { timeLook } from '../look/page-work';

/**
 * The case quiz in the browser at 390x844 (plan step P4): the normal heart
 * and every condition there is, played from start to end by touch, with
 * nothing on the way that tells one heart from another.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

interface Echo {
  settled(): Promise<void>;
  looped(): Promise<void>;
  renderNow(): void;
  showFrame(i: number): void;
  loop(): { frames: number; buildMs: number };
  planeAt(x: number, y: number): { sector: { depthMm: number } } | undefined;
  state(): { labels: number; highlight: string | null; frame: number | null; failed: boolean };
}
interface Hook {
  mainContent(): string;
  controls: { pose(): unknown; state(): { rotationDeg: number; tiltDeg: number } };
  echo: Echo;
  scene: { setPose(pose: unknown, sector: unknown): void; content: { parts: ReadonlyMap<string, unknown>; sector(): { depthMm: number; angleDeg: number } } | null; playback: { count(): number } | null; shownLabels(): string[] };
  cases: { begin(o: { seed?: number; condition?: string }): void; state(): { step: string; found: string[]; missing: string[]; checked: boolean; result: { right: number } | null } };
  caseStage: { ready(): Promise<void>; normal(): Echo | null; bytes(): number };
}
type W = { __echoview: Hook };

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./?debug');
  await page.waitForFunction(() => '__echoview' in window);
  await page.evaluate(() => (window as unknown as W).__echoview.echo.settled());
  return errors;
}
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__echoview.cases.state());
const begin = (page: Page, condition: string) => page.evaluate((condition) => (window as unknown as W).__echoview.cases.begin({ seed: 7, condition }), condition);

/** Set a slider by touching its track where the value is, then nudging nothing: a finger is this exact at best. */
async function touchSlider(page: Page, id: string, value: number): Promise<void> {
  const slider = page.locator(id);
  const box = (await slider.boundingBox())!;
  const { min, max } = await slider.evaluate((e: HTMLInputElement) => ({ min: Number(e.min), max: Number(e.max) }));
  const at = (value - min) / (max - min);
  const thumb = 16;
  if (box.width > box.height) await page.touchscreen.tap(box.x + thumb / 2 + at * (box.width - thumb), box.y + box.height / 2);
  else await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - thumb / 2 - at * (box.height - thumb));
}

/** Window button, rotation, tilt and presses of "−" that lead to each view. */
const WAY: Record<CaseViewId, { window: string; rotation: number; tilt: number; minus: number }> = {
  plax: { window: 'parasternal', rotation: -42, tilt: 0, minus: 0 },
  'psax-pm': { window: 'parasternal', rotation: 56, tilt: 0, minus: 6 },
  a4c: { window: 'apical', rotation: 61, tilt: 0, minus: 0 },
  'subcostal-4c': { window: 'subcostal', rotation: 108, tilt: 0, minus: 0 },
  'subcostal-ivc': { window: 'subcostal', rotation: 37, tilt: 12, minus: 0 },
};

async function find(page: Page, view: CaseViewId): Promise<void> {
  const { window, rotation, tilt, minus } = WAY[view];
  await page.locator(`[data-window="${window}"]`).tap();
  await touchSlider(page, '#slider-rotation', rotation);
  await touchSlider(page, '#slider-tilt', tilt);
  for (let i = 0; i < minus; i++) await page.locator('#rock-minus').tap();
  await expect.poll(async () => (await state(page)).found, { message: `${view} found` }).toContain(view);
}

/** Everything of the page a reader or a screen reader could learn from, images aside. */
async function pageText(page: Page): Promise<string> {
  // once the image is up and nothing on the page changes any more
  await expect(page.locator('#view-main .look-canvas')).toBeVisible();
  const read = (): Promise<string> => page.evaluate(() => `${location.href}\n${document.title}\n${document.getElementById('app')!.outerHTML}`);
  let text = '';
  await expect(async () => {
    const was = text;
    text = await read();
    expect(text === was).toBe(true);
  }).toPass({ intervals: [150], timeout: 10_000 });
  return text;
}

/** What must not differ between hearts, and must name nothing. */
async function givesNothingAway(page: Page): Promise<string> {
  const s = await page.evaluate(() => {
    const h = (window as unknown as W).__echoview;
    return { labels: h.echo.state().labels, highlight: h.echo.state().highlight, scene: [...(h.scene.content?.parts.keys() ?? [])], frames: h.scene.playback?.count() ?? 0, named: h.scene.shownLabels() };
  });
  expect(s).toMatchObject({ labels: 0, highlight: null, frames: 0, named: [] });
  expect(s.scene.filter((id) => id.includes('fluid'))).toEqual([]);
  for (const sel of ['#nearest-view', '#nearest-off', '#highlight-caption', '#toggles', '#notes-open', '#quiz-open', '#case-open', '#view-normal']) await expect(page.locator(sel), sel).toBeHidden();
  return pageText(page);
}

const seenAt = new Map<string, string>();
/** The page at this point of a case, the same for whichever heart got there first. */
function sameForEveryHeart(at: string, text: string): void {
  if (!seenAt.has(at)) seenAt.set(at, text);
  expect(text, `the page ${at}`).toBe(seenAt.get(at));
}

for (const { id } of NAMED_CONDITIONS) {
  test(`${id}: played from start to end by touch`, async ({ page }) => {
    const errors = await open(page);
    await page.locator('#case-open').tap();
    await expect(page.locator('#case-text')).toContainText('may be normal or not');
    await expect(page.locator('#case-note')).toContainText('breathes spontaneously');
    await expect(page.locator('#case-note')).toContainText('accredited trainer has not checked');
    await begin(page, id);

    // nothing is found where the probe lands
    await expect.poll(async () => (await state(page)).checked).toBe(true);
    expect((await state(page)).found).toEqual([]);
    await expect(page.locator('#case-text')).toContainText('Still needed');
    await page.evaluate(() => (window as unknown as W).__echoview.caseStage.ready());
    sameForEveryHeart('looking', await givesNothingAway(page));

    for (const [i, v] of CASE_VIEWS.entries()) {
      await find(page, v);
      await expect(page.locator('#case-title')).toContainText(i + 1 < CASE_VIEWS.length ? `${i + 1} of 5` : 'All five');
      if (i + 1 < CASE_VIEWS.length) await page.locator('#case-next').tap();
    }
    // the angles are where the finger put them, so only the words are compared here
    await givesNothingAway(page);
    sameForEveryHeart('with every view found', await page.locator('#case').innerText());
    await page.locator('#case-answer').tap();

    const c = namedCondition(id);
    for (const f of FINDINGS) {
      sameForEveryHeart(`asking ${f}`, await page.locator('#case').innerText());
      await givesNothingAway(page);
      await expect(page.locator('#controls')).toBeHidden();
      await expect(page.locator('#view-inset')).toBeHidden();
      await page.locator(`#case-choices [data-value="${c.findings.includes(f) ? 'yes' : 'no'}"]`).tap();
    }
    await page.locator('#case-check').tap();

    await expect(page.locator('#case-title')).toHaveText(`${c.name}: 7 of 7 right`);
    await expect(page.locator('#view-normal canvas[data-content="normal"]')).toBeVisible();
    for (const [i, f] of FINDINGS.entries()) {
      await page.locator('#case-chips button').nth(i).tap();
      await expect(page.locator('#case-verdict')).toContainText(c.findings.includes(f) ? 'Yes. Right.' : 'No. Right.');
      await page.evaluate(() => (window as unknown as W).__echoview.caseStage.ready());
      const fluid = c.findings.includes(f) && f.endsWith('fluid');
      if (fluid) {
        await expect(page.locator('#view-main .case-mark-text')).toHaveText(/^\d+ mm$/);
        await expect(page.locator('#case-where')).not.toBeEmpty();
        await expect(page.locator('#beat-toggle')).toBeHidden();
      } else {
        await expect(page.locator('#view-main .case-mark')).toBeHidden();
        await expect(page.locator('#beat-toggle')).toBeVisible();
      }
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(844);
      const main = (await page.locator('#view-main').boundingBox())!;
      const beside = (await page.locator('#view-normal').boundingBox())!;
      expect(Math.abs(main.height - beside.height)).toBeLessThan(2);
      expect(main.height).toBeGreaterThan(190);
    }

    await page.locator('#case-exit').tap();
    await expect(page.locator('#case')).toBeHidden();
    await expect(page.locator('#toggles')).toBeVisible();
    await expect(page.locator('#view-normal')).toBeHidden();
    expect(errors).toEqual([]);
  });
}

test('the probe is moved by touch in the 3D view during a case, and the images stay in reach', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#case-open').tap();
  await page.locator('#case-start').tap();
  await page.locator('#view-inset').tap();
  expect(await page.evaluate(() => (window as unknown as W).__echoview.mainContent())).toBe('scene');
  const turn = page.locator('[data-handle="turn"]');
  await expect(turn).toBeVisible();
  const before = await page.evaluate(() => (window as unknown as W).__echoview.controls.state().rotationDeg);
  // the views change places: take hold of the handle once it stays where it is
  let box = { x: 0, y: 0, width: 0, height: 0 };
  await expect(async () => {
    const was = box;
    box = (await turn.boundingBox())!;
    expect(box).toEqual(was);
  }).toPass({ intervals: [150] });
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y + 20, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => (window as unknown as W).__echoview.controls.state().rotationDeg)).not.toBe(before);
  await page.locator('#view-inset').tap();
  expect(await page.evaluate(() => (window as unknown as W).__echoview.mainContent())).toBe('echo');
  // a tap on the image names nothing
  await page.locator('#view-main canvas[data-content="echo"]').tap({ position: { x: 190, y: 120 } });
  await expect(page.locator('#highlight-caption')).toBeHidden();
  // measured in one go: a button may come or go as the slice settles
  const heights = await page.locator('#case button').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height).filter((h) => h > 0));
  expect(heights.length).toBeGreaterThan(0);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  expect(errors).toEqual([]);
});

test('a case leaves the depth of the images as it found it', async ({ page }) => {
  await open(page);
  const depths = () =>
    page.evaluate(async () => {
      const { echo, scene } = (window as unknown as W).__echoview;
      await echo.settled();
      echo.renderNow();
      return [echo.planeAt(195, 150)?.sector.depthMm, scene.content!.sector().depthMm];
    });
  const oneCase = async (): Promise<void> => {
    await page.locator('#case-open').tap();
    await page.locator('#case-start').tap();
    await expect.poll(depths).toEqual([200, 200]);
    await begin(page, 'normal'); // another one straight after
    await expect.poll(depths).toEqual([200, 200]);
    await page.locator('#case-exit').tap();
  };
  expect(await depths()).toEqual([160, 160]);
  await oneCase();
  await expect.poll(depths).toEqual([160, 160]);
  await page.locator('[data-preset="a4c"]').tap();
  await expect.poll(depths).toEqual([160, 160]);
  await page.evaluate(() => {
    const { scene, controls } = (window as unknown as W).__echoview;
    scene.setPose(controls.pose(), { angleDeg: 90, depthMm: 180 });
  });
  await oneCase();
  await expect.poll(depths).toEqual([180, 180]);
});

test('without the views, "unable to assess" is fair, a guess does not count, and the standard view explains it', async ({ page }) => {
  const errors = await open(page);
  await begin(page, 'pericardial-effusion-large');
  await page.locator('#case-answer').tap();
  await expect(page.locator('#case-text')).toContainText('not found a view');
  for (const f of FINDINGS) await page.locator(`#case-choices [data-value="${f === 'pericardial-fluid' ? 'yes' : 'unable'}"]`).tap();
  await page.locator('#case-check').tap();
  await expect(page.locator('#case-title')).toContainText('0 of 7 right');
  await expect(page.locator('#case-verdict')).toContainText('does not count');
  await expect(page.locator('#case-text')).toContainText('the standard PLAX');
  await expect(page.locator('#view-main .case-mark-text')).toHaveText(/mm$/);
  await page.locator('#case-chips button').first().tap();
  await expect(page.locator('#case-verdict')).toContainText('was fair');
  // a new case starts from nothing
  await page.locator('#case-new').tap();
  await expect(page.locator('#case-title')).toHaveText('Find the views: 0 of 5');
  await expect(page.locator('#view-normal')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the next case can be played and paused, even after a held explanation and with less motion asked for', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await begin(page, 'pericardial-effusion-large');
  await page.locator('#case-answer').tap();
  for (const f of FINDINGS) await page.locator(`#case-choices [data-value="${f === 'pericardial-fluid' ? 'yes' : 'no'}"]`).tap();
  await page.locator('#case-check').tap();
  await expect(page.locator('#beat-toggle')).toBeHidden(); // the measured sign is held
  await page.locator('#case-new').tap();
  await expect(page.locator('#case-title')).toHaveText('Find the views: 0 of 5');
  await page.locator('#beat-toggle').tap();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__echoview.echo.state().frame)).toBeGreaterThan(0);
});

test('with the heartbeat paused, or less motion asked for, the case still shows its own heart', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await begin(page, 'pericardial-effusion-large');
  await page.evaluate(() => (window as unknown as W).__echoview.caseStage.ready());
  const echo = await page.evaluate(() => {
    const { echo } = (window as unknown as W).__echoview;
    echo.renderNow();
    return { frame: echo.state().frame, parts: (echo.state() as unknown as { regions: { partId: string }[] }).regions.map((r) => r.partId) };
  });
  expect(echo.frame).toBe(0);
  expect(echo.parts).toContain('pericardial-fluid');
});

/** The most memory, and the most work a frame, of all conditions there are. */
const BENCH = ['pericardial-effusion-large', 'rv-dilated'] as const;
for (const id of BENCH) test(`${id}: two beating hearts side by side keep the frame and memory budgets under 4x CPU throttle`, async ({ page }, info) => {
  await timeLook(page);
  const errors = await open(page);
  await begin(page, id);
  await page.locator('#case-answer').tap();
  for (const f of FINDINGS) await page.locator(`#case-choices [data-value="${namedCondition(id).findings.includes(f) ? 'yes' : 'no'}"]`).tap();
  await page.locator('#case-check').tap();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.locator('#case-chips button').first().tap(); // LV size: nothing to measure, so both hearts beat
  const f = await page.evaluate(async () => {
    const { echo, caseStage } = (window as unknown as W).__echoview;
    // the cut to explain it on comes from the busy worker first; then one loop is made after the other
    const since = performance.now();
    while (echo.loop().frames < 96 || (caseStage.normal()?.loop().frames ?? 0) < 96) {
      if (performance.now() - since > 30_000) throw new Error('the loops did not come');
      await new Promise((r) => setTimeout(r, 50));
    }
    const normal = caseStage.normal()!;
    // the heart is paused (these tests ask for less motion), so the frames below are the only ones drawn
    if (document.getElementById('beat-toggle')!.dataset['state'] !== 'paused') throw new Error('the heart is playing');
    window.__lookWork.length = 0;
    const frame: number[] = [];
    const next = () => new Promise((r) => requestAnimationFrame(r));
    // away from frame 0, which is on show: its look would not be drawn again (nor for the same phase of a later beat)
    for (const e of [echo, normal]) {
      e.showFrame(12);
      e.renderNow();
    }
    for (let k = 0; k < 60 && window.__lookWork.length < 2; k++) await next();
    for (let i = 0; i < 96; i++) {
      await next();
      window.__lookWork.length = 0;
      const t = performance.now();
      for (const e of [echo, normal]) {
        e.showFrame(i);
        e.renderNow();
      }
      const drawn = performance.now() - t;
      if (echo.state().frame !== i || normal.state().frame !== i) throw new Error(`frame ${i} is not on show`);
      // the scan look of both comes back from its workers: putting it up is part of the frame
      for (let k = 0; k < 60 && window.__lookWork.length < 2; k++) await next();
      if (window.__lookWork.length < 2) throw new Error('the scan look did not come');
      frame.push(drawn + window.__lookWork.reduce((a, b) => a + b, 0));
    }
    frame.sort((a, b) => a - b);
    return { median: frame[48]!, p90: frame[86]!, bytes: caseStage.bytes(), frames: [echo.loop().frames, normal.loop().frames] };
  });
  console.log('case bench', id, JSON.stringify(f));
  await info.attach('case-bench.json', { body: JSON.stringify(f), contentType: 'application/json' });
  expect(Math.min(...f.frames)).toBeGreaterThanOrEqual(BUDGET.phases);
  expect(f.median).toBeLessThanOrEqual(BUDGET.frameMs);
  expect(f.p90).toBeLessThanOrEqual(BUDGET.frameMs * 1.5);
  expect(f.bytes).toBeLessThanOrEqual(BUDGET.memoryBytes);
  expect(errors).toEqual([]);
});
