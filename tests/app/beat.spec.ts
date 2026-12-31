import { expect, test, type Page } from '@playwright/test';

/**
 * The beating heart as people get it (plan step R2), on a phone: it beats
 * soon after the page opens, can be paused, lies still at end-diastole in a
 * quiz, and does not move unasked for those who want less motion.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

interface Hook {
  beat: { ready(): Promise<void>; show(frame: number): void; figures(): { loopFrames: number; echoFrames: number; sceneFrames: number } };
  echo: { settled(): Promise<void>; state(): { frame: number | null; labelIds: string[]; regions: { partId: string }[] }; renderNow(): void; setOptions(o: { look: boolean }): void };
  scene: { renderNow(): void; shownLabels(): string[] };
  controls: { setPreset(id: string): void };
}
type W = { __echoview: Hook };

const open = async (page: Page, query = '?debug'): Promise<string[]> => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`./${query}`);
  await expect(page.locator('#view-main canvas[data-content="echo"]')).toBeVisible();
  return errors;
};
/** The phases the echo image shows within a time; null is the still heart. */
const phases = (page: Page, ms = 600): Promise<(number | null)[]> =>
  page.evaluate(async (ms) => {
    const app = (window as unknown as W).__echoview;
    const seen = new Set<number | null>();
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      await new Promise((r) => requestAnimationFrame(r));
      seen.add(app.echo.state().frame);
    }
    return [...seen];
  }, ms);
const loaded = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as W).__echoview.beat.ready());
const pause = (page: Page) => page.getByRole('button', { name: 'Pause the heartbeat' });
const play = (page: Page) => page.getByRole('button', { name: 'Play the heartbeat' });

test.describe('for most people', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('the heart beats by itself; pausing holds the phase and playing goes on', async ({ page }) => {
    const errors = await open(page);
    await expect(pause(page)).toBeVisible();
    await expect.poll(async () => (await phases(page)).length).toBeGreaterThan(5);
    await loaded(page);
    const f = await page.evaluate(() => (window as unknown as W).__echoview.beat.figures());
    expect([f.echoFrames, f.sceneFrames]).toEqual([f.loopFrames, f.loopFrames]);

    await pause(page).tap();
    await expect(play(page)).toBeVisible();
    const held = await phases(page);
    expect(held).toHaveLength(1);
    expect(held[0]).not.toBeNull();
    await play(page).tap();
    expect((await phases(page)).length).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });

  test('the picture itself moves, in the echo image and in the small 3D view, without a debug hook', async ({ page }) => {
    await open(page, '');
    expect(await page.evaluate(() => '__echoview' in window)).toBe(false);
    for (const at of ['#view-main', '#view-inset']) {
      const shots = new Set<string>();
      // the CI runner draws 3D in software: a screenshot there takes more than a second
      await expect.poll(async () => shots.add((await page.locator(at).screenshot()).toString('base64')).size, { message: at, timeout: 30_000 }).toBeGreaterThan(3);
    }
  });

  test('a quiz shows the still heart, answers included, and the beat comes back after it', async ({ page }) => {
    await open(page);
    await loaded(page);
    await page.locator('#quiz-open').tap();
    await expect(page.locator('#quiz')).toBeVisible();
    await expect(pause(page)).toBeHidden();
    await expect.poll(() => phases(page, 300)).toEqual([null]);
    await page.evaluate(() => (window as unknown as W).__echoview.echo.settled());
    if (await page.locator('#quiz-choices button').count()) await page.locator('#quiz-choices button').first().tap();
    else await page.locator('#view-main canvas[data-content="echo"]').tap();
    await expect(page.locator('#quiz-next')).toBeVisible();
    expect(await phases(page)).toEqual([null]);
    await page.locator('#quiz-exit').tap();
    await expect(pause(page)).toBeVisible();
    await expect.poll(async () => (await phases(page)).length).toBeGreaterThan(5);
  });

  test('a heart paused before a quiz stays paused after it', async ({ page }) => {
    await open(page);
    await loaded(page);
    await pause(page).tap();
    await page.locator('#quiz-open').tap();
    await expect(page.locator('#quiz')).toBeVisible();
    await page.locator('#quiz-exit').tap();
    await expect(play(page)).toBeVisible();
    // the quiz has let the loop go: what is left is the still heart
    await expect.poll(() => phases(page)).toEqual([null]);
  });

  test('asking the device for less motion while it beats pauses it', async ({ page }) => {
    await open(page);
    await loaded(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(play(page)).toBeVisible();
    expect(await phases(page)).toHaveLength(1);
  });
});

test('with less motion asked for, the heart lies still until it is played', async ({ page }) => {
  await open(page);
  await expect(play(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await phases(page)).toEqual([null]);
  await play(page).tap();
  await expect.poll(async () => (await phases(page)).length).toBeGreaterThan(5);
});

test('names keep their places through the beat: none gives way to another and comes back', async ({ page }) => {
  await open(page);
  await play(page).tap();
  await loaded(page);
  await pause(page).tap();
  for (const id of ['psax-av', 'a2c', 'a4c', 'plax'] as const) {
    const phases = await page.evaluate(async (id) => {
      const app = (window as unknown as W).__echoview;
      app.echo.setOptions({ look: false }); // with the scan look, the names of a phase wait for its picture
      app.controls.setPreset(id);
      await app.beat.ready();
      return Array.from({ length: 24 }, (_, i) => {
        app.beat.show(i);
        app.echo.renderNow();
        app.scene.renderNow();
        const { labelIds, regions } = app.echo.state();
        return { named: [...labelIds], cut: regions.map((r) => r.partId) };
      });
    }, id);
    const ever = new Set(phases.flatMap((p) => p.named));
    expect(ever.size, id).toBeGreaterThan(4);
    // a structure named in one phase is named in every phase that shows it
    for (const [i, p] of phases.entries()) for (const part of ever) expect(p.named.includes(part), `${id}: ${part} in phase ${i}`).toBe(p.cut.includes(part));
  }
});

test('says that the echo image is being drawn until it is there', async ({ page }) => {
  let go = (): void => {};
  const held = new Promise<void>((r) => (go = r));
  await page.route(/slice\.worker/, async (route) => {
    await held;
    await route.continue();
  });
  await open(page);
  const note = page.locator('#echo-drawing');
  await expect(note).toBeVisible();
  await expect(note).toHaveText('Drawing the echo image…');
  go();
  await expect(note).toHaveCount(0);
});

test('the button is large enough to tap and covers no other control', async ({ page }) => {
  await open(page);
  const box = (await play(page).boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  for (const other of ['#quiz-open', '#notes-open', '#view-inset']) {
    const b = await page.locator(other).boundingBox();
    if (!b) continue;
    const apart = b.x >= box.x + box.width || box.x >= b.x + b.width || b.y >= box.y + box.height || box.y >= b.y + b.height;
    expect(apart, other).toBe(true);
  }
});
