import { expect, test, type Page } from '@playwright/test';
import { planeFromPose, type PlanePoint } from '../../src/core';
import { buildHeartModel } from '../../src/anatomy';
import { sliceParts, type Slice } from '../../src/slice/geometry';
import { VIEW_IDS, viewPresets, type ViewId } from '../../src/views';
import { QUESTION_KINDS, buildDeck, checkTap, pointOnPart, quizData, tapQuestion, quizView, type Question } from '../../src/quiz';
import { quizLength } from '../../src/app/quiz';

/**
 * Step Q1 in the browser at 390x844: the quiz opens from the echo view,
 * hides what would give the answer away, takes taps on the echo image and
 * taps on choices, and works with every preset and every question kind. The
 * questions are cross-checked against the engine run here in Node, from the
 * same presets and labels.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

const W = 390;
const H = 844;

const parts = buildHeartModel();
const presets = viewPresets(parts);
const data = quizData(parts, presets);
const slices = new Map<ViewId, Slice>(presets.map((v) => [v.id, sliceParts(parts, planeFromPose(v.pose))]));

interface Hook {
  echo: {
    settled(): Promise<void>;
    renderNow(): void;
    screenAt(q: PlanePoint): { x: number; y: number } | undefined;
    state(): { look: boolean; labels: number; highlight: string | null };
  };
  quiz: {
    state(): { running: boolean; index: number; length: number; question: Question | null; answered: { correct: boolean } | null };
  };
}

async function open(page: Page, seed: number): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`./?debug&seed=${seed}`);
  await expect(page.locator('#controls')).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { __echoview?: Hook }).__echoview));
  return errors;
}

/** Wait until the question is on screen and answerable, paint, and read what the page shows. */
async function current(page: Page) {
  await expect(page.locator('#quiz')).toHaveAttribute('data-ready', 'true');
  return page.evaluate(async () => {
    const h = (window as unknown as { __echoview: Hook }).__echoview;
    await h.echo.settled();
    h.echo.renderNow();
    return { quiz: h.quiz.state(), echo: h.echo.state() };
  });
}

async function tapPlane(page: Page, q: PlanePoint): Promise<void> {
  const s = await page.evaluate((p) => (window as unknown as { __echoview: Hook }).__echoview.echo.screenAt(p), q);
  const b = await page.locator('#view-main canvas[data-content="echo"]').boundingBox();
  if (!s || !b) throw new Error('echo image not painted');
  await page.touchscreen.tap(b.x + s.x, b.y + s.y);
}

/** A point on another structure of the view where a tap at the target is not forgiven; else outside the sector. */
function wrongPoint(viewId: ViewId, targetId: string): PlanePoint {
  const v = quizView(data, viewId);
  const s = slices.get(viewId)!;
  const q = tapQuestion(v, v.targets.find((t) => t.id === targetId)!);
  for (const other of v.targets) {
    if (other.id === targetId) continue;
    const p = pointOnPart(s, other.id);
    if (p && !checkTap(data, q, s, p).correct) return p;
  }
  return { lateral: -40, depth: 5 };
}

/** Seeds whose one-round decks together give every preset every question kind. */
function coveringSeeds(): number[] {
  const want = new Set(VIEW_IDS.flatMap((v) => QUESTION_KINDS.map((k) => `${v}:${k}`)));
  const seeds: number[] = [];
  for (let seed = 1; want.size > 0 && seed < 200; seed++) {
    const got = buildDeck(data, { seed, length: quizLength(data) }).map((q) => `${q.viewId}:${q.kind}`);
    if (got.some((k) => want.has(k))) {
      seeds.push(seed);
      for (const k of got) want.delete(k);
    }
  }
  if (want.size) throw new Error(`no seeds cover ${[...want].join(', ')}`);
  return seeds;
}

test('the quiz opens from the echo view and fits 390x844, hiding what gives the answer away', async ({ page }) => {
  const errors = await open(page, 1);
  const button = page.locator('#quiz-open');
  await expect(button).toBeVisible();
  const bb = (await button.boundingBox())!;
  expect(bb.height).toBeGreaterThanOrEqual(44);
  await button.tap();
  const { echo } = await current(page);
  await expect(page.locator('#quiz')).toBeVisible();
  for (const sel of ['#controls', '[data-row="view"]', '[data-row="labels"]', '[data-row="color"]', '#view-inset', '#quiz-open', '#notes-open']) {
    await expect(page.locator(sel), sel).toBeHidden();
  }
  expect(echo.labels).toBe(0);
  const size = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight }));
  expect(size.sw).toBeLessThanOrEqual(W);
  expect(size.sh).toBeLessThanOrEqual(H);
  const view = (await page.locator('#view-main').boundingBox())!;
  const panel = (await page.locator('#quiz').boundingBox())!;
  expect(view.height).toBeGreaterThan(H * 0.45);
  expect(panel.y + panel.height).toBeLessThanOrEqual(H + 0.5);
  for (const b of await page.locator('#quiz button:visible').all()) {
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await page.locator('#quiz-exit').tap();
  await expect(page.locator('#quiz')).toBeHidden();
  await expect(page.locator('#controls')).toBeVisible();
  await expect(page.locator('[data-row="view"]')).toBeVisible();
  expect(errors).toEqual([]);
});

/** How many pixels of the echo image, the scan look under it included, are clearly not grey; the marker dot at the apex is blue in every image and left out. */
async function colouredPixels(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const h = (window as unknown as { __echoview: Hook }).__echoview;
    const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
    h.echo.renderNow();
    // the look comes from its worker a moment later, and reaches its canvas a frame or a few after
    for (let i = 0; i < 300 && !h.echo.state().look; i++) await frame();
    await new Promise((r) => setTimeout(r, 150));
    const [under, over] = document.querySelectorAll<HTMLCanvasElement>('#view-main canvas');
    const c = document.createElement('canvas');
    c.width = over!.width;
    c.height = over!.height;
    const g = c.getContext('2d')!;
    g.drawImage(under!, 0, 0);
    const middle = g.getImageData(c.width / 2 - 100, 200, 200, 200).data;
    if (!middle.some((v, i) => i % 4 < 3 && v > 60)) throw new Error('the scan look was not drawn');
    g.drawImage(over!, 0, 0);
    const top = Math.ceil((c.height / over!.clientHeight) * 24);
    const { data } = g.getImageData(0, top, c.width, c.height - top);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) - Math.min(data[i]!, data[i + 1]!, data[i + 2]!) > 12) n++;
    }
    return n;
  });
}

test('questions are asked in grey, highlight included, and the colours come back with the answer', async ({ page }) => {
  // a deck with a name question, whose highlight would otherwise be in the part's colour
  const seed = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((s) => buildDeck(data, { seed: s, length: quizLength(data) })[0]!.kind === 'name')!;
  await open(page, seed);
  await page.evaluate(() => (window as unknown as { __echoview: Hook }).__echoview.echo.settled());
  expect(await colouredPixels(page)).toBeGreaterThan(1000);
  await page.locator('#quiz-open').tap();
  const { echo } = await current(page);
  expect(echo.highlight).not.toBeNull();
  expect(await colouredPixels(page)).toBe(0);
  await page.locator('#quiz-choices button').first().tap();
  expect(await colouredPixels(page)).toBeGreaterThan(1000);
  await page.locator('#quiz-exit').tap();
  // Color off stays off through a question and its answer
  await page.locator('[data-row="color"] [data-value="Off"]').tap();
  await page.locator('#quiz-open').tap();
  await current(page);
  await page.locator('#quiz-exit').tap();
  expect(await colouredPixels(page)).toBe(0);
});

test('a slice that fails says so instead of freezing, and the quiz skips the question', async ({ page }) => {
  // while `breakSlices` is set, poses reach the worker without a plane, so the real slicing code throws
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage as (m: object, transfer: Transferable[]) => void;
    Worker.prototype.postMessage = function (this: Worker, m: object, transfer: Transferable[] = []): void {
      const broken = (window as unknown as { breakSlices?: boolean }).breakSlices && 'plane' in m;
      post.call(this, broken ? { ...m, plane: null } : m, transfer);
    } as typeof Worker.prototype.postMessage;
  });
  const setBroken = (on: boolean) => page.evaluate((b) => void ((window as unknown as { breakSlices: boolean }).breakSlices = b), on);
  const echo = () =>
    page.evaluate(async () => {
      const h = (window as unknown as { __echoview: { echo: { settled(): Promise<void>; state(): { failed: boolean; pose: unknown; inWorker: boolean } } } }).__echoview;
      await h.echo.settled();
      const { failed, pose, inWorker } = h.echo.state();
      return { failed, shows: pose !== null, inWorker };
    });
  const errors = await open(page, 1);
  expect(await echo()).toEqual({ failed: false, shows: true, inWorker: true });

  await setBroken(true);
  await page.locator('[data-preset="a4c"]').tap();
  expect(await echo()).toEqual({ failed: true, shows: false, inWorker: true });
  const image = page.locator('#view-main canvas[data-content="echo"]');
  await expect(image).toHaveAttribute('aria-label', /could not be drawn/);
  await setBroken(false);
  await page.locator('[data-preset="plax"]').tap();
  expect(await echo()).toEqual({ failed: false, shows: true, inWorker: true });
  await expect(image).toHaveAttribute('aria-label', /^Echo image/);

  await setBroken(true);
  await page.locator('#quiz-open').tap();
  await expect(page.locator('#quiz-feedback')).toContainText('does not count');
  await setBroken(false);
  await page.locator('#quiz-next').tap();
  const { quiz } = await current(page);
  expect(quiz.index).toBe(1);
  await expect(page.locator('#quiz-score')).toHaveText('Score 0/0');
  await expect(page.locator('#quiz-feedback')).toHaveText('');

  // a quiz with nothing but failed images does not praise the score
  await page.locator('#quiz-exit').tap();
  await setBroken(true);
  await page.locator('#quiz-open').tap();
  for (let i = 0; i < quiz.length; i++) {
    await expect(page.locator('#quiz-progress')).toHaveText(`Question ${i + 1} of ${quiz.length}`);
    await expect(page.locator('#quiz-feedback')).toContainText('does not count');
    await page.locator('#quiz-next').tap();
  }
  await expect(page.locator('#quiz-prompt')).toHaveText('Quiz done: 0 of 0');
  await expect(page.locator('#quiz-feedback')).toHaveText(/nothing was scored/);
  expect(errors).toEqual([]);
});

for (const seed of coveringSeeds()) {
  test(`quiz with seed ${seed}: every question answered on screen, right and wrong, matches the engine`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = await open(page, seed);
    const expected = buildDeck(data, { seed, length: quizLength(data) });
    await page.locator('#quiz-open').tap();
    let right = 0;
    for (let i = 0; i < expected.length; i++) {
      const want = expected[i]!;
      const { quiz, echo } = await current(page);
      // same question as the engine builds in Node from the same presets and labels
      expect(quiz.index).toBe(i);
      expect(quiz.question).toEqual(JSON.parse(JSON.stringify(want)));
      await expect(page.locator('#quiz-prompt')).toHaveText(want.prompt);
      // nothing names the answer while asking
      expect(echo.labels, `${want.viewId} ${want.kind}`).toBe(0);
      await expect(page.locator('#view-inset')).toBeHidden();
      const correct = i % 2 === 0;
      if (want.kind === 'tap') {
        expect(echo.highlight).toBeNull();
        const p = correct ? pointOnPart(slices.get(want.viewId)!, want.target.id)! : wrongPoint(want.viewId, want.target.id);
        await tapPlane(page, p);
      } else {
        if (want.kind === 'name') expect(echo.highlight).toBe(want.target.id);
        await expect(page.locator('#quiz-choices button')).toHaveCount(4);
        const rightId = want.kind === 'name' ? want.target.id : want.viewId;
        const pick = correct ? rightId : want.choices.find((c) => c.id !== rightId)!.id;
        await page.locator(`#quiz-choices button[data-value="${pick}"]`).tap();
      }
      await expect(page.locator('#quiz')).toHaveAttribute('data-result', correct ? 'correct' : 'wrong');
      await expect(page.locator('#quiz-feedback')).toHaveText(correct ? /^Correct/ : /^Not quite/);
      if (correct) right++;
      // revealed: the answer is named and the 3D view is back
      const after = await page.evaluate(() => {
        const h = (window as unknown as { __echoview: Hook }).__echoview;
        h.echo.renderNow();
        return h.echo.state();
      });
      if (want.kind !== 'view') expect(after.highlight).toBe(want.target.id);
      expect(after.labels).toBeGreaterThan(0);
      await expect(page.locator('#view-inset')).toBeVisible();
      await expect(page.locator('#quiz-score')).toContainText(`Score ${right}/${i + 1}`);
      await page.locator('#quiz-next').tap();
    }
    await expect(page.locator('#quiz-prompt')).toHaveText(`Quiz done: ${right} of ${expected.length}`);
    await expect(page.locator('#quiz-feedback')).toContainText('Practise:');
    await page.locator('#quiz-next').tap();
    await expect(page.locator('#quiz-prompt')).not.toHaveText(/Quiz done/);
    expect(errors).toEqual([]);
  });
}
