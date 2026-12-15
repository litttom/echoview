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
    state(): { labels: number; highlight: string | null };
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
  const b = await page.locator('#view-main canvas').first().boundingBox();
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
  for (const sel of ['#controls', '[data-row="view"]', '[data-row="labels"]', '#view-inset', '#quiz-open']) {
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
